package stores

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/Cawlumm/lyftr-backend/models"
)

func (c *mealCatalog) note(key string, body []byte, expected int64) (MealRecord, error) {
	var n models.KitchenNote
	if err := json.Unmarshal(body, &n); err != nil {
		return MealRecord{}, err
	}
	for _, lot := range n.Lots {
		_, rev, err := c.lot(lot)
		if err != nil {
			return MealRecord{}, err
		}
		if rev == 0 {
			return MealRecord{}, ErrKitchen
		}
	}
	if n.EventKey != nil {
		if _, err := c.one("event", *n.EventKey); err != nil {
			return MealRecord{}, err
		}
	}
	if expected == 0 {
		return scanMeal(c.tx.QueryRow(`INSERT INTO kitchen_notes(owner_id,key,body) VALUES(?,?,?) ON CONFLICT DO NOTHING RETURNING key,body,revision,updated_at`, c.owner, key, string(body)))
	}
	return scanMeal(c.tx.QueryRow(`UPDATE kitchen_notes SET body=?,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner_id=? AND key=? AND revision=? RETURNING key,body,revision,updated_at`, string(body), c.owner, key, expected))
}

func (s *MealStore) kitchenGet(owner int64, kind, key string) (MealRecord, error) {
	return inTx(s.db, func(tx *sql.Tx) (MealRecord, error) { return catalog(tx, owner).one(kind, key) })
}
func (c *mealCatalog) one(kind, key string) (MealRecord, error) {
	a, err := c.kitchenList(kind, "", key, 1, 0)
	if err != nil {
		return MealRecord{}, err
	}
	if len(a) == 0 {
		return MealRecord{}, sql.ErrNoRows
	}
	return a[0], nil
}
func (c *mealCatalog) kitchenList(kind, query, key string, limit, offset int) ([]MealRecord, error) {
	statement := `SELECT key,body,revision,updated_at,'','' FROM kitchen_notes WHERE owner_id=? AND (?='' OR key=?) AND instr(lower(body),lower(?))>0 ORDER BY updated_at DESC,key LIMIT ? OFFSET ?`
	args := []any{c.owner, key, key, query, limit, offset}
	if kind == "event" {
		statement = `SELECT e.key,e.body,1,e.created_at,e.actor,coalesce(u.key,'') FROM kitchen_events e
  LEFT JOIN kitchen_events u ON u.owner_id=e.owner_id AND u.reversal_of=e.key
  WHERE e.owner_id=?`
		args = []any{c.owner}
		if key != "" {
			statement += " AND e.key=?"
			args = append(args, key)
		}
		if query != "" {
			statement += " AND e.key IN (SELECT event_key FROM inventory_movements WHERE owner_id=? AND lot=?)"
			args = append(args, c.owner, query)
		}
		statement += " ORDER BY e.id DESC LIMIT ? OFFSET ?"
		args = append(args, limit, offset)
	}
	rows, err := c.tx.Query(statement, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MealRecord{}
	for rows.Next() {
		var r MealRecord
		var b string
		if err = rows.Scan(&r.Key, &b, &r.Revision, &r.Updated, &r.Actor, &r.ReversedBy); err != nil {
			return nil, err
		}
		r.Body = json.RawMessage(b)
		out = append(out, r)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if kind == "event" {
		for i := range out {
			out[i].Movements, err = c.movements(out[i].Key)
			if err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}
func (c *mealCatalog) movements(key string) ([]Movement, error) {
	rows, err := c.tx.Query("SELECT lot,delta,coalesce(before_body,'null'),after_body FROM inventory_movements WHERE owner_id=? AND event_key=? ORDER BY lot", c.owner, key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Movement
	for rows.Next() {
		var m Movement
		var a, b []byte
		if err = rows.Scan(&m.Lot, &m.Delta, &a, &b); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(a, &m.Before); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(b, &m.After); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

type ReviewTask struct {
	Key   string `json:"key"`
	Day   string `json:"day"`
	Type  string `json:"type"`
	Title string `json:"title"`
}
type KitchenReview struct {
	Today    []ReviewTask `json:"today"`
	Pending  []ReviewTask `json:"pending"`
	Notes    []MealRecord `json:"notes"`
	Expired  []string     `json:"expired"`
	UseFirst []string     `json:"use_first"`
}

// Derive outstanding work from the household's local calendar. Checking a
// shopping box is not proof of a purchase. Never infer inventory changes.
func (c *mealCatalog) tasks(today string) ([]ReviewTask, error) {
	rows, err := c.tx.Query("SELECT body FROM meal_records WHERE owner_id=? AND kind='week' AND key<=coalesce(date(?,'+7 days'),'9999-12-31') ORDER BY key DESC", c.owner, today)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tasks := []ReviewTask{}
	seen := map[string]bool{}
	add := func(typ, day, title string) {
		key := fmt.Sprintf("%x", sha256.Sum256([]byte(typ+"|"+day+"|"+title)))
		if day <= today && !seen[key] {
			tasks = append(tasks, ReviewTask{key, day, typ, title})
			seen[key] = true
		}
	}
	for rows.Next() {
		var raw []byte
		var week models.Week
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &week); err != nil {
			return nil, err
		}
		for _, item := range week.Shopping {
			add("grocery", item.Trip, "Grocery run")
		}
		for _, p := range week.Prep {
			if p.Cooking {
				add("cook", p.Day, p.Time+" · "+p.Task)
			}
		}
		for _, m := range week.Meals {
			if m.Source == "cook" {
				add("cook", m.Day, m.Slot+" · "+m.Dish)
			}
		}
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	resolved, err := c.tx.Query("SELECT review_key FROM kitchen_events WHERE owner_id=? AND review_key IS NOT NULL", c.owner)
	if err != nil {
		return nil, err
	}
	defer resolved.Close()
	for resolved.Next() {
		var key string
		if err = resolved.Scan(&key); err != nil {
			return nil, err
		}
		delete(seen, key)
	}
	if err = resolved.Err(); err != nil {
		return nil, err
	}
	pending := []ReviewTask{}
	for _, t := range tasks {
		if seen[t.Key] {
			pending = append(pending, t)
		}
	}
	return pending, nil
}
func (s *MealStore) Review(owner int64, today string) (KitchenReview, error) {
	return inTx(s.db, func(tx *sql.Tx) (KitchenReview, error) {
		c := catalog(tx, owner)
		r := KitchenReview{Notes: []MealRecord{}, Expired: []string{}, UseFirst: []string{}}
		tasks, err := c.tasks(today)
		if err != nil {
			return r, err
		}
		r.Pending = []ReviewTask{}
		r.Today = []ReviewTask{}
		for _, task := range tasks {
			if task.Day == today {
				r.Today = append(r.Today, task)
			} else {
				r.Pending = append(r.Pending, task)
			}
		}
		rows, err := tx.Query(`SELECT key FROM meal_records WHERE owner_id=? AND kind='stock' AND json_extract(body,'$.quantity')>0 AND json_extract(body,'$.expires')<=date(?,'+3 days') ORDER BY json_extract(body,'$.expires')`, owner, today)
		if err != nil {
			return r, err
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			if err = rows.Scan(&k); err != nil {
				return r, err
			}
			r.UseFirst = append(r.UseFirst, k)
		}
		if err = rows.Err(); err != nil {
			return r, err
		}
		// A note linked to several lots remains active until the last one runs out.
		rows, err = tx.Query(`SELECT n.key,n.body,n.revision,n.updated_at FROM kitchen_notes n WHERE n.owner_id=?
   AND NOT coalesce(json_extract(n.body,'$.archived'),0)
   AND NOT EXISTS(SELECT 1 FROM kitchen_events e WHERE e.owner_id=n.owner_id AND e.reversal_of=json_extract(n.body,'$.event_key'))
   AND (coalesce(json_array_length(n.body,'$.lots'),0)=0 OR EXISTS(
    SELECT 1 FROM json_each(n.body,'$.lots') l JOIN meal_records s ON s.owner_id=n.owner_id AND s.kind='stock' AND s.key=l.value WHERE json_extract(s.body,'$.quantity')>0))
   ORDER BY n.updated_at DESC`, owner)
		if err != nil {
			return r, err
		}
		defer rows.Close()
		for rows.Next() {
			n, err := scanMeal(rows)
			if err != nil {
				return r, err
			}
			var b models.KitchenNote
			if err = json.Unmarshal(n.Body, &b); err != nil {
				return r, err
			}
			if b.Expires != "" && b.Expires < today {
				r.Expired = append(r.Expired, n.Key)
			} else {
				r.Notes = append(r.Notes, n)
			}
		}
		return r, rows.Err()
	})
}
