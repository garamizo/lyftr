package stores

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
)

type MealStore struct{ db *sql.DB }

type Household struct {
	Owner  int64 `json:"owner_id"`
	Own    bool  `json:"is_owner"`
	Guests int   `json:"guests"`
}

type MealRecord struct {
	Key      string          `json:"key"`
	Body     json.RawMessage `json:"body"`
	Revision int64           `json:"revision"`
	Updated  string          `json:"updated_at,omitempty"`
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
	return scanMeal(s.db.QueryRow(`SELECT key,body,revision,updated_at FROM meal_records
 WHERE owner_id=? AND kind=? AND key=?`, owner, kind, key))
}

func (s *MealStore) Save(owner int64, kind, key string, body json.RawMessage, expected int64) (MealRecord, error) {
	if expected == 0 {
		return scanMeal(s.db.QueryRow(`INSERT INTO meal_records(owner_id,kind,key,body) VALUES(?,?,?,?)
 ON CONFLICT DO NOTHING RETURNING key,body,revision,updated_at`, owner, kind, key, string(body)))
	}
	return scanMeal(s.db.QueryRow(`UPDATE meal_records SET body=?,revision=revision+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE owner_id=? AND kind=? AND key=? AND revision=? RETURNING key,body,revision,updated_at`, string(body), owner, kind, key, expected))
}

func (s *MealStore) List(owner int64, kind, query string, limit, offset int) ([]MealRecord, error) {
	rows, err := s.db.Query(`SELECT key,body,revision,updated_at FROM meal_records
 WHERE owner_id=? AND kind=? AND instr(lower(body),lower(?))>0
 ORDER BY json_extract(body,'$.day') DESC,key LIMIT ? OFFSET ?`, owner, kind, query, limit, offset)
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
	return out, rows.Err()
}
