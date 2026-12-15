package stores

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/Cawlumm/lyftr-backend/models"
)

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

func (c *mealCatalog) link(key *string, unit string) error {
	if key == nil {
		return nil
	} // Legacy or deliberately unlinked.
	p, ok := c.products[*key]
	if !ok {
		var raw []byte
		err := c.tx.QueryRow("SELECT body FROM meal_products WHERE owner_id=? AND key=?", c.owner, *key).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrProductLink
		}
		if err != nil {
			return err
		}
		if err = json.Unmarshal(raw, &p); err != nil {
			return err
		}
		c.products[*key] = p
	}
	if !models.CompatibleUnits(unit, p.Unit) {
		return ErrProductLink
	}
	return nil
}

func (c *mealCatalog) recipe(raw json.RawMessage) (*models.Portion, error) {
	var r models.Recipe
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, err
	}
	for _, i := range r.Ingredients {
		if err := c.link(i.ProductKey, i.Unit); err != nil {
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
	case "recipe":
		n, err := c.recipe(r.Body)
		r.PerServing = n
		return err
	case "week":
		var week models.Week
		if err := json.Unmarshal(r.Body, &week); err != nil {
			return err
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
	var unit string
	if err := c.tx.QueryRow("SELECT unit FROM meal_products WHERE owner_id=? AND key=? AND revision=?", c.owner, key, expected).Scan(&unit); err != nil {
		return MealRecord{}, err
	}
	var p models.Product
	if err := json.Unmarshal(body, &p); err != nil {
		return MealRecord{}, err
	}
	if !models.CompatibleUnits(unit, p.Unit) {
		return MealRecord{}, ErrProductLink
	}
	return scanMeal(c.tx.QueryRow(`UPDATE meal_products SET body=?,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE owner_id=? AND key=? AND revision=? RETURNING key,body,revision,updated_at`, string(body), c.owner, key, expected))
}
