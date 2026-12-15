package stores

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/Cawlumm/lyftr-backend/models"
)

var ErrKitchen = errors.New("conflicting kitchen event or insufficient inventory")

type Movement struct {
	Lot    string        `json:"lot"`
	Delta  float64       `json:"delta"`
	Before *models.Stock `json:"before,omitempty"`
	After  models.Stock  `json:"after"`
}

func (c *mealCatalog) lot(key string) (models.Stock, int64, error) {
	var s models.Stock
	var raw []byte
	var revision int64
	err := c.tx.QueryRow("SELECT body,revision FROM meal_records WHERE owner_id=? AND kind='stock' AND key=?", c.owner, key).Scan(&raw, &revision)
	if errors.Is(err, sql.ErrNoRows) {
		return s, 0, nil
	}
	if err != nil {
		return s, 0, err
	}
	err = json.Unmarshal(raw, &s)
	return s, revision, err
}
func (c *mealCatalog) insertEvent(key string, e models.KitchenEvent, actor string) error {
	raw, err := json.Marshal(e)
	if err != nil {
		return err
	}
	res, err := c.tx.Exec(`INSERT INTO kitchen_events(owner_id,key,body,actor,reversal_of,review_key)
 VALUES(?,?,?,?,nullif(?,''),nullif(?,'')) ON CONFLICT DO NOTHING`, c.owner, key, string(raw), actor, e.Reverses, e.Review)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrKitchen
	}
	return nil
}

// The event, the snapshot of every changed lot and the balance projection
// commit together. Retain the original units to keep older clients editable.
func (c *mealCatalog) apply(event, lot string, before, after models.Stock, revision int64) (MealRecord, error) {
	var prev any
	delta := *after.Quantity
	if revision != 0 {
		raw, err := json.Marshal(before)
		if err != nil {
			return MealRecord{}, err
		}
		prev = string(raw)
		delta -= *before.Quantity
	}
	raw, err := json.Marshal(after)
	if err != nil {
		return MealRecord{}, err
	}
	if _, err = c.tx.Exec(`INSERT INTO inventory_movements(owner_id,event_key,lot,delta,before_body,after_body) VALUES(?,?,?,?,?,?)`, c.owner, event, lot, delta, prev, string(raw)); err != nil {
		return MealRecord{}, err
	}
	r, err := scanMeal(c.tx.QueryRow(`INSERT INTO meal_records(owner_id,kind,key,body) VALUES(?,'stock',?,?)
 ON CONFLICT(owner_id,kind,key) DO UPDATE SET body=excluded.body,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE revision=? RETURNING key,body,revision,updated_at`, c.owner, lot, string(raw), revision))
	if err != nil {
		return r, err
	}
	return r, c.enrich("stock", &r)
}
func sameIdentity(a, b models.Stock) bool {
	return a.Unit == b.Unit && a.Prepared == b.Prepared && keyValue(a.ProductKey) == keyValue(b.ProductKey) && keyValue(a.RecipeKey) == keyValue(b.RecipeKey)
}
func keyValue(k *string) string {
	if k == nil {
		return ""
	}
	return *k
}

// Journal absolute physical counts too. Optimistic revisions protect the
// original set_inventory API from overwriting a newer cooking transaction.
func (c *mealCatalog) count(lot string, body []byte, expected int64, actor string) (MealRecord, error) {
	old, rev, err := c.lot(lot)
	if err != nil {
		return MealRecord{}, err
	}
	if rev != expected {
		return MealRecord{}, sql.ErrNoRows
	}
	var s models.Stock
	if err = json.Unmarshal(body, &s); err != nil {
		return MealRecord{}, err
	}
	if _, err = c.link(s.ProductKey, *s.Quantity, s.Unit); err != nil {
		return MealRecord{}, err
	}
	if rev != 0 && !sameIdentity(old, s) {
		// Allow linking a legacy lot once without changing the measurement.
		if old.ProductKey != nil || old.Unit != s.Unit || old.Prepared || s.Prepared {
			return MealRecord{}, ErrKitchen
		}
	}
	id := fmt.Sprintf("count-%x", sha256.Sum256([]byte(fmt.Sprintf("%s:%d", lot, rev))))
	e := models.KitchenEvent{Type: "count", Day: s.AsOf, Title: s.Name, Notes: s.Notes}
	if err = c.insertEvent(id, e, actor); err != nil {
		return MealRecord{}, err
	}
	return c.apply(id, lot, old, s, rev)
}
func (c *mealCatalog) move(key string, e models.KitchenEvent, i models.KitchenItem, newLot bool) error {
	old, rev, err := c.lot(i.Lot)
	if err != nil {
		return err
	}
	if newLot != (rev == 0) {
		return ErrKitchen
	}
	s := old
	s.AsOf = e.Day
	if newLot {
		s = models.Stock{Name: i.Name, Quantity: &i.Quantity, Unit: i.Unit, ProductKey: i.ProductKey, Location: i.Location, Section: i.Section, AsOf: e.Day, Expires: i.Expires, Prepared: e.Type == "cook", RecipeKey: e.RecipeKey}
	} else {
		delta := i.Quantity
		if e.Type == "cook" {
			delta = -delta
		}
		if old.ProductKey != nil {
			amount, err := c.link(old.ProductKey, math.Abs(delta), i.Unit)
			if err != nil {
				return err
			}
			base, err := c.link(old.ProductKey, 1, old.Unit)
			if err != nil {
				return err
			}
			delta = math.Copysign(amount.Quantity/base.Quantity, delta)
		} else if !strings.EqualFold(i.Unit, old.Unit) {
			return ErrProductLink
		}
		q := *old.Quantity + delta
		if math.Abs(q) < 1e-10 {
			q = 0
		}
		if q < 0 || q == *old.Quantity || math.IsInf(q, 0) {
			return ErrKitchen
		}
		s.Quantity = &q
	}
	_, err = c.apply(key, i.Lot, old, s, rev)
	return err
}

func (c *mealCatalog) post(key string, body []byte, expected int64, actor string) (MealRecord, error) {
	if expected != 0 {
		return MealRecord{}, ErrKitchen
	}
	var e models.KitchenEvent
	if err := json.Unmarshal(body, &e); err != nil {
		return MealRecord{}, err
	}
	// An identical retry returns the original receipt, even after undo.
	prior, err := c.kitchenList("event", "", key, 1, 0)
	if err != nil {
		return MealRecord{}, err
	}
	if len(prior) > 0 {
		if !bytes.Equal(prior[0].Body, body) {
			return MealRecord{}, ErrKitchen
		}
		return prior[0], nil
	}
	if e.RecipeKey != nil {
		var exists bool
		if err = c.tx.QueryRow("SELECT EXISTS(SELECT 1 FROM meal_records WHERE owner_id=? AND kind='recipe' AND key=?)", c.owner, *e.RecipeKey).Scan(&exists); err != nil {
			return MealRecord{}, err
		}
		if !exists {
			return MealRecord{}, ErrKitchen
		}
	}
	if e.Review != "" {
		tasks, err := c.tasks("9999-12-31")
		if err != nil {
			return MealRecord{}, err
		}
		found := false
		for _, t := range tasks {
			if t.Key == e.Review && (e.Type == "skip" || e.Type == t.Type) {
				found = true
				break
			}
		}
		if !found {
			return MealRecord{}, ErrKitchen
		}
	}
	if err = c.insertEvent(key, e, actor); err != nil {
		return MealRecord{}, err
	}
	if e.Type == "undo" {
		if err = c.undo(key, e); err != nil {
			return MealRecord{}, err
		}
	}
	for _, item := range e.Items {
		if err = c.move(key, e, item, e.Type == "grocery"); err != nil {
			return MealRecord{}, err
		}
	}
	if e.Output != nil {
		if err = c.move(key, e, *e.Output, true); err != nil {
			return MealRecord{}, err
		}
	}
	return c.one("event", key)
}

func (c *mealCatalog) undo(key string, e models.KitchenEvent) error {
	target, err := c.one("event", e.Reverses)
	if err != nil {
		return err
	}
	var original models.KitchenEvent
	if err = json.Unmarshal(target.Body, &original); err != nil {
		return err
	}
	if original.Type == "undo" {
		return ErrKitchen
	}
	for _, m := range target.Movements {
		old, rev, err := c.lot(m.Lot)
		if err != nil {
			return err
		}
		if rev == 0 || !sameIdentity(old, m.After) {
			return ErrKitchen
		}
		s := old
		q := *old.Quantity - m.Delta
		if math.Abs(q) < 1e-10 {
			q = 0
		}
		if q < 0 {
			return ErrKitchen
		}
		if original.Type == "count" && m.Before != nil {
			// A count may include a location change. Don't erase a later edit.
			a, _ := json.Marshal(old)
			b, _ := json.Marshal(m.After)
			if !bytes.Equal(a, b) {
				return ErrKitchen
			}
			s = *m.Before
			q = *s.Quantity
		}
		s.Quantity = &q
		s.AsOf = e.Day
		if _, err = c.apply(key, m.Lot, old, s, rev); err != nil {
			return err
		}
	}
	// Release the work item while keeping the review reference in the audit body.
	_, err = c.tx.Exec("UPDATE kitchen_events SET review_key=NULL WHERE owner_id=? AND key=?", c.owner, e.Reverses)
	return err
}
