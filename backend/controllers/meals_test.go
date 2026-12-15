package controllers

import (
	"fmt"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
	"net/http"
	"strings"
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

func TestRecipeDetails(t *testing.T) {
	setupTestDB(t)
	owner := createTestUser(t)
	request := productRequest(t)
	items := []gin.H{
		{"name": "Rice", "quantity": 250, "unit": "g"},
		{"name": "Water", "quantity": 500, "unit": "ml"},
	}
	recipe := gin.H{"name": "Rice", "servings": 4, "ingredients": items}
	request(owner, "recipe", "rice", recipe, 0, 200)
	if err := db.BuildSchema(); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := db.DB.QueryRow("SELECT count(*) FROM meal_recipes WHERE owner_id=? AND recipe_key='rice' AND yield_quantity IS NULL AND image_url IS NULL", owner).Scan(&count); err != nil || count != 1 {
		t.Fatal("legacy recipe", err)
	}
	recipe["instructions"] = strings.Repeat("a", 64001)
	request(owner, "recipe", "rice", recipe, 1, 400)
	directions := strings.Repeat("Simmer slowly.\n", 400) + "Rest for five minutes."
	recipe["instructions"] = directions
	for _, bad := range []string{"http://example.org/a", "javascript:alert(1)", "https:///a", "https://user:password@example.org/a", "https://example.org/" + strings.Repeat("x", 2048)} {
		recipe["image_url"] = bad
		request(owner, "recipe", "rice", recipe, 1, 400)
	}
	recipe["image_url"] = "https://example.org/rice.jpg"
	recipe["yield_amount"] = gin.H{"quantity": 0, "unit": "g"}
	request(owner, "recipe", "rice", recipe, 1, 400)
	recipe["yield_amount"] = gin.H{"quantity": 650, "unit": "g"}
	request(owner, "recipe", "rice", recipe, 1, 200)
	request(owner, "recipe", "rice", recipe, 1, 409)
	var text, photo, unit string
	var portion float64
	err := db.DB.QueryRow("SELECT instructions,image_url,yield_unit,portion_quantity FROM meal_recipes WHERE owner_id=? AND recipe_key='rice' AND revision=2", owner).Scan(&text, &photo, &unit, &portion)
	if err != nil || text != directions || photo != recipe["image_url"] || unit != "g" || portion != 162.5 {
		t.Fatal("recipe view", err)
	}
	var name string
	var qty float64
	err = db.DB.QueryRow("SELECT name,quantity,unit FROM meal_recipe_ingredients WHERE owner_id=? AND recipe_key='rice' AND position=2", owner).Scan(&name, &qty, &unit)
	if err != nil || name != "Water" || qty != 500 || unit != "ml" {
		t.Fatal("ingredient view", err)
	}
}
