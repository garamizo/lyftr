package controllers

import (
	"encoding/json"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
	"sync"
	"testing"
)

func TestKitchenIsolationReversalAndContention(t *testing.T) {
	setupTestDB(t)
	owner := createTestUser(t)
	other, _ := registerAndLogin(t, "other@kitchen.test", "password123")
	request := productRequest(t)
	day := "2026-12-14"
	lot := gin.H{"name": "Loin", "unit": "lb", "quantity": 1, "location": "freezer", "as_of": day}
	request(owner, "stock", "loin", lot, 0, 200)
	var event string
	if err := db.DB.QueryRow("SELECT key FROM kitchen_events WHERE owner_id=?", owner).Scan(&event); err != nil {
		t.Fatal(err)
	}
	if request(other, "event", event, nil, 0, 200)["body"] != nil {
		t.Fatal("event leak")
	}
	request(other, "note", "private", gin.H{"day": day, "title": "Source", "notes": "Frozen", "lots": []string{"loin"}}, 0, 409)
	request(other, "event", "undo", gin.H{"day": day, "type": "undo", "reverses": event}, 0, 409)
	request(owner, "event", "bad", gin.H{"day": day, "type": "adjust", "title": "Snack", "items": []gin.H{{"lot": "loin", "unit": "lb", "quantity": 0}}}, 0, 400)
	request(owner, "event", "bad", gin.H{"day": day, "type": "adjust", "title": "Snack", "items": []gin.H{{"lot": "loin", "unit": "lb", "quantity": -2}}}, 0, 409)
	var wg sync.WaitGroup
	results := make(chan bool, 2)
	for _, key := range []string{"one", "two"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := th.s.Meals.Save(owner, "event", key, json.RawMessage(`{"type":"adjust","day":"2026-12-14","title":"Snack","items":[{"lot":"loin","quantity":-1,"unit":"lb"}]}`), 0)
			results <- err == nil
		}()
	}
	wg.Wait()
	if <-results == <-results {
		t.Fatal("one and only one of two competing deductions should succeed")
	}
	var actual string
	if err := db.DB.QueryRow("SELECT key FROM kitchen_events WHERE owner_id=? AND key IN ('one','two')", owner).Scan(&actual); err != nil {
		t.Fatal(err)
	}
	request(owner, "event", "restore", gin.H{"day": day, "type": "undo", "reverses": actual}, 0, 200)
	request(owner, "event", "remove", gin.H{"day": day, "type": "undo", "reverses": event}, 0, 200)
	if request(owner, "stock", "loin", nil, 0, 200)["body"].(map[string]any)["quantity"] != float64(0) {
		t.Fatal("incorrect balance")
	}
	var total float64
	if err := db.DB.QueryRow("SELECT sum(delta) FROM inventory_movements WHERE owner_id=?", owner).Scan(&total); err != nil || total != 0 {
		t.Fatal("projection mismatch", total, err)
	}
}
