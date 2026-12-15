package stores

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/Cawlumm/lyftr-backend/models"
)

type MealStore struct{ db *sql.DB }

type Household struct {
	Owner  int64 `json:"owner_id"`
	Own    bool  `json:"is_owner"`
	Guests int   `json:"guests"`
}

type MealRecord struct {
	Actor          string                  `json:"actor,omitempty"`
	ReversedBy     string                  `json:"reversed_by,omitempty"`
	Movements      []Movement              `json:"movements,omitempty"`
	StandardAmount *models.Amount          `json:"standard_amount,omitempty"`
	PerServing     *models.Portion         `json:"nutrition_per_serving,omitempty"`
	MealNutrition  map[int]*models.Portion `json:"meal_nutrition,omitempty"`
	Key            string                  `json:"key"`
	Body           json.RawMessage         `json:"body"`
	Revision       int64                   `json:"revision"`
	Updated        string                  `json:"updated_at,omitempty"`
}

var ErrHousehold = errors.New("household membership conflict")

func (s *MealStore) Household(uid int64) (Household, error) {
	var h Household
	err := s.db.QueryRow(`WITH selected AS (
 SELECT coalesce(m.owner_id,u.id) AS id FROM users u LEFT JOIN meal_members m ON u.id=m.user_id WHERE u.id=?)
 SELECT id, id=?, (SELECT count(*) FROM meal_members WHERE owner_id=selected.id) FROM selected`, uid, uid).Scan(&h.Owner, &h.Own, &h.Guests)
	return h, err
}

// Only a household owner can create capabilities. Persist a digest, never the secret.
func (s *MealStore) NewCredential(uid int64, purpose string) (string, error) {
	var random [32]byte
	rand.Read(random[:])
	secret := "meal_" + base64.RawURLEncoding.EncodeToString(random[:])
	hash := sha256.Sum256([]byte(secret))
	var owner int64
	err := s.db.QueryRow(`INSERT INTO meal_credentials(owner_id,purpose,digest,expires)
 SELECT id,?,?,CASE WHEN ?='invite' THEN unixepoch()+900 END FROM users
 WHERE id=? AND NOT EXISTS(SELECT 1 FROM meal_members WHERE user_id=?)
 ON CONFLICT(owner_id,purpose) DO UPDATE SET digest=excluded.digest,expires=excluded.expires
 RETURNING owner_id`, purpose, hash[:], purpose, uid, uid).Scan(&owner)
	return secret, err
}

func (s *MealStore) Revoke(uid int64, purpose string) error {
	_, err := s.db.Exec("DELETE FROM meal_credentials WHERE owner_id=? AND purpose=?", uid, purpose)
	return err
}

func (s *MealStore) ResolveKey(secret string, write bool) (int64, error) {
	hash := sha256.Sum256([]byte(secret))
	var owner int64
	err := s.db.QueryRow(`SELECT owner_id FROM meal_credentials WHERE digest=? AND
 (purpose='writer' OR (purpose='reader' AND NOT ?))`, hash[:], write).Scan(&owner)
	return owner, err
}

func (s *MealStore) Join(uid int64, code string) error {
	hash := sha256.Sum256([]byte(code))
	return inTxDo(s.db, func(tx *sql.Tx) error {
		var owner int64
		err := tx.QueryRow(`DELETE FROM meal_credentials WHERE digest=? AND purpose='invite' AND expires>unixepoch() RETURNING owner_id`, hash[:]).Scan(&owner)
		if err != nil {
			return err
		}
		if owner == uid {
			return ErrHousehold
		}
		var busy bool
		if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM meal_members WHERE user_id=? OR owner_id=?)", uid, uid).Scan(&busy); err != nil {
			return err
		}
		if busy {
			return ErrHousehold
		}
		if _, err := tx.Exec("DELETE FROM meal_credentials WHERE owner_id=?", uid); err != nil {
			return err
		}
		_, err = tx.Exec("INSERT INTO meal_members(user_id,owner_id) VALUES(?,?)", uid, owner)
		return err
	})
}

// A guest leaves alone. An owner disconnects all guests and outstanding credentials.
func (s *MealStore) Disconnect(uid int64) error {
	return inTxDo(s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM meal_credentials WHERE owner_id=?", uid); err != nil {
			return err
		}
		_, err := tx.Exec("DELETE FROM meal_members WHERE user_id=? OR owner_id=?", uid, uid)
		return err
	})
}

func scanMeal(row interface{ Scan(...any) error }) (MealRecord, error) {
	var r MealRecord
	var body string
	err := row.Scan(&r.Key, &body, &r.Revision, &r.Updated)
	r.Body = json.RawMessage(body)
	return r, err
}

func (s *MealStore) Get(owner int64, kind, key string) (MealRecord, error) {
	if kind == "event" || kind == "note" {
		return s.kitchenGet(owner, kind, key)
	}
	if kind == "product" {
		return scanMeal(s.db.QueryRow("SELECT key,body,revision,updated_at FROM meal_products WHERE owner_id=? AND key=?", owner, key))
	}
	return inTx(s.db, func(tx *sql.Tx) (MealRecord, error) {
		r, err := scanMeal(tx.QueryRow(`SELECT key,body,revision,updated_at FROM meal_records
 WHERE owner_id=? AND kind=? AND key=?`, owner, kind, key))
		if err != nil {
			return MealRecord{}, err
		}
		err = catalog(tx, owner).enrich(kind, &r)
		return r, err
	})
}

func (s *MealStore) Save(owner int64, kind, key string, body json.RawMessage, expected int64) (MealRecord, error) {
	return s.SaveAs(owner, kind, key, body, expected, "member")
}
func (s *MealStore) SaveAs(owner int64, kind, key string, body json.RawMessage, expected int64, actor string) (MealRecord, error) {
	return s.SaveWithProducts(owner, kind, key, body, expected, actor, nil)
}

// A recipe revision and any new ingredient labels commit or roll back together.
func (s *MealStore) SaveWithProducts(owner int64, kind, key string, body json.RawMessage, expected int64, actor string, products map[string]json.RawMessage) (MealRecord, error) {
	return inTx(s.db, func(tx *sql.Tx) (MealRecord, error) {
		c := catalog(tx, owner)
		if len(products) > 0 {
			if kind != "recipe" {
				return MealRecord{}, ErrProductLink
			}
			if err := c.importLabels(body, products); err != nil {
				return MealRecord{}, err
			}
		}
		switch kind {
		case "event":
			return c.post(key, body, expected, actor)
		case "note":
			return c.note(key, body, expected)
		case "stock":
			return c.count(key, body, expected, actor)
		}
		if kind == "product" {
			return c.saveProduct(key, body, expected)
		}
		var r MealRecord
		var err error
		if expected == 0 {
			r, err = scanMeal(tx.QueryRow(`INSERT INTO meal_records(owner_id,kind,key,body) VALUES(?,?,?,?)
 ON CONFLICT DO NOTHING RETURNING key,body,revision,updated_at`, owner, kind, key, string(body)))
		} else {
			r, err = scanMeal(tx.QueryRow(`UPDATE meal_records SET body=?,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE owner_id=? AND kind=? AND key=? AND revision=? RETURNING key,body,revision,updated_at`, string(body), owner, kind, key, expected))
		}
		if err != nil {
			return MealRecord{}, err
		}
		err = c.enrich(kind, &r)
		return r, err
	})
}

func (s *MealStore) List(owner int64, kind, query string, limit, offset int) ([]MealRecord, error) {
	return inTx(s.db, func(tx *sql.Tx) ([]MealRecord, error) {
		if kind == "event" || kind == "note" {
			return catalog(tx, owner).kitchenList(kind, query, "", limit, offset)
		}
		var rows *sql.Rows
		var err error
		if kind == "available" {
			kind = "stock"
			rows, err = tx.Query(`SELECT key,body,revision,updated_at FROM meal_records
   WHERE owner_id=? AND kind='stock' AND json_extract(body,'$.quantity')>0 AND instr(lower(body),lower(?))>0 ORDER BY key LIMIT ? OFFSET ?`, owner, query, limit, offset)
		} else if kind == "product" {
			rows, err = tx.Query(`SELECT key,body,revision,updated_at FROM meal_products
             WHERE owner_id=? AND (instr(lower(name),lower(?))>0 OR instr(key,lower(?))>0)
             ORDER BY name COLLATE NOCASE,key LIMIT ? OFFSET ?`, owner, query, query, limit, offset)
		} else {
			rows, err = tx.Query(`SELECT key,body,revision,updated_at FROM meal_records
 WHERE owner_id=? AND kind=? AND instr(lower(body),lower(?))>0
 ORDER BY json_extract(body,'$.day') DESC,key LIMIT ? OFFSET ?`, owner, kind, query, limit, offset)
		}
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []MealRecord{}
		for rows.Next() {
			r, err := scanMeal(rows)
			if err != nil {
				return nil, err
			}
			out = append(out, r)
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		c := catalog(tx, owner)
		for i := range out {
			if err := c.enrich(kind, &out[i]); err != nil {
				return nil, err
			}
		}
		return out, nil
	})
}
