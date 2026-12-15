package controllers

import (
	"fmt"
	"testing"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/gin-gonic/gin"
)

func TestProductLinksAndNutrition(t *testing.T) {
	setupTestDB(t)
	owner := createTestUser(t)
	other, _ := registerAndLogin(t, "other@sample.com", "password123")
	request := func(uid int64, kind, key string, body gin.H, rev, want int) map[string]any {
		t.Helper()
		method := "GET"
		var payload gin.H
		if body != nil {
			method = "PUT"
			payload = gin.H{"expected_revision": rev, "body": body}
		}
		c, w := newContext(uid, method, "/", payload)
		c.Params = gin.Params{{Key: "owner", Value: fmt.Sprint(uid)}, {Key: "kind", Value: kind}, {Key: "key", Value: key}}
		th.AccountMealRecord(c)
		if w.Code != want {
			t.Fatalf("%s %s %s: %d want %d: %s", method, kind, key, w.Code, want, w.Body.String())
		}
		if want != 200 {
			return nil
		}
		return decodeResponse(t, w)["data"].(map[string]any)
	}
	nutrients := gin.H{"calories": 200, "protein": 10, "carbs": 30, "fat": 4}
	label := gin.H{"name": "Oats", "quantity": 100, "unit": "g", "nutrition": nutrients}
	request(owner, "product", "oats", label, 0, 400)
	nutrients["fiber"] = 6
	request(owner, "product", "oats", label, 0, 200)
	request(owner, "product", "oats", label, 0, 409)
	request(owner, "product", "milk", gin.H{"name": "Milk", "quantity": 100, "unit": "ml", "nutrition": nutrients}, 0, 200)
	if request(other, "product", "oats", nil, 0, 200)["body"] != nil {
		t.Fatal("cross-household product")
	}
	lot := gin.H{"product_key": "oats", "name": "Oats", "quantity": 0.5, "unit": "kg", "location": "pantry", "as_of": "2026-12-14"}
	request(other, "stock", "bag", lot, 0, 400)
	request(owner, "stock", "bag", lot, 0, 200)
	lot["unit"] = "ml"
	request(owner, "stock", "bag", lot, 1, 400)
	if request(owner, "stock", "bag", nil, 0, 200)["revision"] != float64(1) {
		t.Fatal("bad edit was not rolled back")
	}
	oats := gin.H{"product_key": "oats", "name": "Oats", "quantity": 0.2, "unit": "kg"}
	milk := gin.H{"name": "Milk", "quantity": 0.1, "unit": "L"}
	recipe := gin.H{"name": "Porridge", "ingredients": []any{oats, milk}, "servings": 4}
	if request(owner, "recipe", "porridge", recipe, 0, 200)["nutrition_per_serving"] != nil {
		t.Fatal("reported incomplete nutrition")
	}
	milk["product_key"] = "missing"
	request(owner, "recipe", "porridge", recipe, 1, 400)
	milk["product_key"] = "milk"
	result := request(owner, "recipe", "porridge", recipe, 1, 200)
	n := result["nutrition_per_serving"].(map[string]any)
	for k, v := range map[string]float64{"calories": 150, "protein": 7.5, "carbs": 22.5, "fat": 3, "fiber": 4.5} {
		if n[k] != v {
			t.Fatalf("wrong %s: %v", k, n)
		}
	}
	day := "2026-12-14"
	auto := gin.H{"day": day, "slot": "lunch", "dish": "Porridge", "recipe_key": "porridge", "diners": []string{"A", "B"}, "source": "cook"}
	manual := gin.H{"day": day, "slot": "dinner", "dish": "Porridge", "recipe_key": "porridge", "diners": []string{"B"}, "source": "leftovers", "nutrition": nutrients}
	week := gin.H{"monday": day, "cook": "A", "meals": []any{auto, manual}}
	saved := request(owner, "week", day, week, 0, 200)
	if len(saved["meal_nutrition"].(map[string]any)) != 1 {
		t.Fatal("overrode manual nutrition")
	}
	if saved["body"].(map[string]any)["meals"].([]any)[0].(map[string]any)["nutrition"] != nil {
		t.Fatal("froze calculated nutrition")
	}
	label["unit"] = "ml"
	request(owner, "product", "oats", label, 1, 400)
	label["unit"] = "g"
	nutrients["calories"] = 300
	request(owner, "product", "oats", label, 1, 200)
	request(owner, "product", "oats", label, 1, 409)
	if err := db.BuildSchema(); err != nil {
		t.Fatal(err)
	}
	read := request(owner, "week", day, nil, 0, 200)
	if read["meal_nutrition"].(map[string]any)["0"].(map[string]any)["calories"] != float64(200) || read["revision"] != float64(1) {
		t.Fatal("stale or modified week")
	}
	if request(owner, "stock", "bag", nil, 0, 200)["body"].(map[string]any)["quantity"] != 0.5 {
		t.Fatal("planning changed inventory")
	}
}
