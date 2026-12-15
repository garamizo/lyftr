package stores

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/Cawlumm/lyftr-backend/models"
)

var ErrLabelConflict = errors.New("different product label already exists")

// Imports use the same validation as ordinary household products. Reusing a
// matching label is safe, but a recipe edit must never change other recipes.
func (c *mealCatalog) importLabels(body json.RawMessage, products map[string]json.RawMessage) error {
	var recipe models.Recipe
	if err := json.Unmarshal(body, &recipe); err != nil {
		return err
	}
	referenced := make(map[string]bool)
	for _, ingredient := range recipe.Ingredients {
		if ingredient.ProductKey != nil {
			referenced[*ingredient.ProductKey] = true
		}
	}
	for key, raw := range products {
		label, err := models.MealBody("product", key, raw)
		if err != nil || !referenced[key] {
			return ErrProductLink
		}
		_, err = c.saveProduct(key, label, 0)
		if errors.Is(err, sql.ErrNoRows) {
			var old []byte
			if err := c.tx.QueryRow("SELECT body FROM meal_products WHERE owner_id=? AND key=?", c.owner, key).Scan(&old); err != nil {
				return err
			}
			if !bytes.Equal(old, label) {
				return ErrLabelConflict
			}
		} else if err != nil {
			return err
		}
	}
	return nil
}

var ErrUnitInUse = errors.New("package size in use")
var ErrProductLink = errors.New("unknown household product or incompatible unit")

// Resolve each distinct reference once in the same SQLite snapshot as the plan.
// Derived values stay outside Body so a checkbox edit never freezes them.
type mealCatalog struct {
	tx       *sql.Tx
	owner    int64
	products map[string]models.Product
	recipes  map[string]*models.Portion
}

func catalog(tx *sql.Tx, owner int64) *mealCatalog {
	return &mealCatalog{tx, owner, make(map[string]models.Product), make(map[string]*models.Portion)}
}

func (c *mealCatalog) link(key *string, quantity float64, unit string) (*models.Amount, error) {
	if key == nil {
		return nil, nil // Legacy or deliberately unlinked.
	}
	p, ok := c.products[*key]
	if !ok {
		var raw []byte
		err := c.tx.QueryRow("SELECT body FROM meal_products WHERE owner_id=? AND key=?", c.owner, *key).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrProductLink
		}
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &p); err != nil {
			return nil, err
		}
		c.products[*key] = p
	}
	amount, ok := p.StandardAmount(quantity, unit)
	if !ok {
		return nil, ErrProductLink
	}
	return &amount, nil
}

func (c *mealCatalog) recipe(raw json.RawMessage) (*models.Portion, error) {
	var r models.Recipe
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, err
	}
	for _, i := range r.Ingredients {
		if _, err := c.link(i.ProductKey, i.Quantity, i.Unit); err != nil {
			return nil, err
		}
	}
	return r.PerServing(c.products), nil
}

func (c *mealCatalog) byKey(key string) (*models.Portion, error) {
	if n, ok := c.recipes[key]; ok {
		return n, nil
	}
	var raw []byte
	err := c.tx.QueryRow("SELECT body FROM meal_records WHERE owner_id=? AND kind='recipe' AND key=?", c.owner, key).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		c.recipes[key] = nil
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	n, err := c.recipe(raw)
	c.recipes[key] = n
	return n, err
}

func (c *mealCatalog) enrich(kind string, r *MealRecord) error {
	switch kind {
	case "stock":
		var stock models.Stock
		if err := json.Unmarshal(r.Body, &stock); err != nil {
			return err
		}
		if stock.Quantity == nil {
			return ErrProductLink
		}
		amount, err := c.link(stock.ProductKey, *stock.Quantity, stock.Unit)
		r.StandardAmount = amount
		return err
	case "recipe":
		n, err := c.recipe(r.Body)
		r.PerServing = n
		return err
	case "week":
		var week models.Week
		if err := json.Unmarshal(r.Body, &week); err != nil {
			return err
		}
		for _, item := range week.Shopping {
			if _, err := c.link(item.ProductKey, item.Quantity, item.Unit); err != nil {
				return err
			}
		}
		for i, m := range week.Meals {
			if m.Nutrition != nil || m.RecipeKey == nil {
				continue
			}
			n, err := c.byKey(*m.RecipeKey)
			if err != nil {
				return err
			}
			if n != nil {
				if r.MealNutrition == nil {
					r.MealNutrition = make(map[int]*models.Portion)
				}
				r.MealNutrition[i] = n
			}
		}
	}
	return nil
}

func (c *mealCatalog) saveProduct(key string, body json.RawMessage, expected int64) (MealRecord, error) {
	if expected == 0 {
		return scanMeal(c.tx.QueryRow(`INSERT INTO meal_products(owner_id,key,body) VALUES(?,?,?)
        ON CONFLICT DO NOTHING RETURNING key,body,revision,updated_at`, c.owner, key, string(body)))
	}
	var previous []byte
	if err := c.tx.QueryRow("SELECT body FROM meal_products WHERE owner_id=? AND key=? AND revision=?", c.owner, key, expected).Scan(&previous); err != nil {
		return MealRecord{}, err
	}
	var p models.Product
	if err := json.Unmarshal(body, &p); err != nil {
		return MealRecord{}, err
	}
	var old models.Product
	if err := json.Unmarshal(previous, &old); err != nil {
		return MealRecord{}, err
	}
	if !models.CompatibleUnits(old.Unit, p.Unit) {
		return MealRecord{}, ErrProductLink
	}
	if len(old.UnitSizes) > 0 {
		if err := c.checkUsedSizes(key, old, p); err != nil {
			return MealRecord{}, err
		}
	}
	return scanMeal(c.tx.QueryRow(`UPDATE meal_products SET body=?,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE owner_id=? AND key=? AND revision=? RETURNING key,body,revision,updated_at`, string(body), c.owner, key, expected))
}

// A full replacement must not remove or resize a unit in use by another record.
// The references and the revision-checked product update share one transaction.
func (c *mealCatalog) checkUsedSizes(key string, old, next models.Product) error {
	rows, err := c.tx.Query(`
        SELECT json_extract(body,'$.unit') FROM meal_records
        WHERE owner_id=? AND kind='stock' AND json_extract(body,'$.product_key')=?
        UNION
        SELECT json_extract(item.value,'$.unit') FROM meal_records r,
          json_each(r.body,CASE r.kind WHEN 'recipe' THEN '$.ingredients' ELSE '$.shopping' END) item
        WHERE r.owner_id=? AND r.kind IN ('recipe','week') AND json_extract(item.value,'$.product_key')=?`, c.owner, key, c.owner, key)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var unit string
		if err := rows.Scan(&unit); err != nil {
			return err
		}
		before, _ := old.StandardAmount(1, unit)
		after, ok := next.StandardAmount(1, unit)
		if !ok || before != after {
			return ErrUnitInUse
		}
	}
	return rows.Err()
}
