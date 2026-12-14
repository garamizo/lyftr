package controllers

import (
	"fmt"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
	"net/http"
	"testing"
)

func TestMealSharingAndRevocation(t *testing.T) {
	setupTestDB(t)
	owner := createTestUser(t)
	guest, _ := registerAndLogin(t, "guest@sample.com", "password123")
	issue := func(purpose string) string {
		c, w := newContext(owner, "POST", "/", nil)
		setParam(c, "purpose", purpose)
		th.MealCredential(c)
		if w.Code != 201 {
			t.Fatalf("issue %s: %d", purpose, w.Code)
		}
		return decodeResponse(t, w)["data"].(map[string]any)["secret"].(string)
	}
	join := func(code string, want int) {
		c, w := newContext(guest, "POST", "/", gin.H{"code": code})
		th.JoinHousehold(c)
		if w.Code != want {
			t.Fatalf("join: %d want %d", w.Code, want)
		}
	}
	body := gin.H{"expected_revision": 0, "body": gin.H{"name": "Beans", "location": "pantry", "unit": "kg", "quantity": 1, "as_of": "2026-12-15"}}
	record := func(user int64, key, method string, want int) {
		c, w := newContext(user, method, "/", body)
		c.Params = gin.Params{{Key: "kind", Value: "stock"}, {Key: "key", Value: "beans"}, {Key: "owner", Value: fmt.Sprint(owner)}}
		if key != "" {
			c.Request.Header.Set("Authorization", "Bearer "+key)
			th.AuthenticateMealAgent(c)
		} else {
			th.AccountMealRecord(c)
		}
		if w.Code != want {
			t.Fatalf("%s: %d want %d", method, w.Code, want)
		}
	}
	reader, writer := issue("reader"), issue("writer")
	record(guest, "", "GET", 403)
	record(0, reader, "PUT", 403)
	record(0, writer, "PUT", 200)
	record(0, reader, "GET", 200)
	record(0, writer, "PUT", 409)
	invite := issue("invite")
	record(0, invite, "GET", 403)
	join(invite, 200)
	join(invite, 400)
	record(guest, "", "GET", 200)
	body["expected_revision"] = 1
	record(guest, "", "PUT", 200)
	record(0, writer, "PUT", 409)
	body["expected_revision"] = 2
	body["body"].(gin.H)["quantity"] = -1
	record(0, writer, "PUT", 400)
	c, w := newContext(guest, "POST", "/", nil)
	setParam(c, "purpose", "writer")
	th.MealCredential(c)
	if w.Code != 403 {
		t.Fatal("guest issued a household key")
	}
	c, w = newContext(owner, http.MethodDelete, "/", nil)
	th.DisconnectHousehold(c)
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
	record(guest, "", "GET", 403)
	record(0, writer, "GET", 403)
	record(0, reader, "GET", 403)
	record(owner, "", "GET", 200)
	var n int
	if err := db.DB.QueryRow("SELECT count(*) FROM food_logs").Scan(&n); err != nil || n != 0 {
		t.Fatal("planning modified the diary")
	}
}

func TestMealWeekValidation(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	meal := gin.H{"day": "2026-12-14", "dish": "Rice", "slot": "lunch", "diners": []string{"Lauren"}, "source": "cook"}
	week := gin.H{"monday": "2026-12-14", "cook": "Gui", "meals": []any{meal, meal}}
	save := func(want int) {
		c, w := newContext(uid, "PUT", "/", gin.H{"body": week, "expected_revision": 0})
		c.Params = gin.Params{{Key: "owner", Value: fmt.Sprint(uid)}, {Key: "kind", Value: "week"}, {Key: "key", Value: "2026-12-14"}}
		th.AccountMealRecord(c)
		if w.Code != want {
			t.Fatalf("week: %d want %d", w.Code, want)
		}
	}
	save(400)
	week["meals"] = []any{meal}
	meal["day"] = "2026-12-21"
	save(400)
	meal["day"] = "2026-12-14"
	meal["nutrition"] = gin.H{"calories": 155}
	save(400)
	meal["nutrition"] = gin.H{"calories": 155, "protein": 4, "carbs": 34, "fat": 0}
	save(200)
}
