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
	request := productRequest(t)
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

func productRequest(t *testing.T) func(int64, string, string, gin.H, int, int) map[string]any {
	return func(uid int64, kind, key string, body gin.H, rev, want int) map[string]any {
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
}

func TestPackageSizes(t *testing.T) {
	setupTestDB(t)
	owner := createTestUser(t)
	request := productRequest(t)
	label := gin.H{"name": "Beans", "quantity": 100, "unit": "g", "nutrition": gin.H{"calories": 120, "protein": 9, "carbs": 20, "fat": 1, "fiber": 5}}
	can := gin.H{"name": "can", "quantity": 400, "unit": "g"}
	large := gin.H{"name": "large can", "quantity": 0.8, "unit": "kg"}
	for _, bad := range []gin.H{
		{"name": " CAN ", "quantity": 100, "unit": "g"},
		{"name": "kg", "quantity": 100, "unit": "g"},
		{"name": "jar", "quantity": 100, "unit": "ml"},
		{"name": "pack", "quantity": 4, "unit": "can"},
		{"name": "jar", "quantity": 0, "unit": "g"},
	} {
		label["unit_sizes"] = []gin.H{can, bad}
		request(owner, "product", "beans", label, 0, 400)
	}
	label["unit_sizes"] = []gin.H{can, large}
	request(owner, "product", "beans", label, 0, 200)
	var quantity float64
	if err := db.DB.QueryRow("SELECT quantity FROM meal_product_units WHERE owner_id=? AND product_key='beans' AND name='can'", owner).Scan(&quantity); err != nil || quantity != 400 {
		t.Fatal("missing unit size", err)
	}
	stock := gin.H{"product_key": "beans", "name": "Beans", "unit": "can", "quantity": 2, "location": "pantry", "as_of": "2026-12-14"}
	for _, method := range []gin.H{stock, nil} {
		result := request(owner, "stock", "beans-lot", method, 0, 200)
		amount := result["standard_amount"].(map[string]any)
		if amount["quantity"] != float64(800) || amount["unit"] != "g" || result["body"].(map[string]any)["quantity"] != float64(2) {
			t.Fatal("wrong can balance", result)
		}
	}
	label["unit_sizes"] = []gin.H{large}
	request(owner, "product", "beans", label, 1, 400)
	half := gin.H{"product_key": "beans", "name": "Beans", "quantity": 0.5, "unit": " LARGE  CAN "}
	extra := gin.H{"product_key": "beans", "name": "Beans", "quantity": 100, "unit": "g"}
	recipe := gin.H{"name": "Soup", "servings": 4, "ingredients": []gin.H{half, extra}}
	result := request(owner, "recipe", "soup", recipe, 0, 200)
	if result["nutrition_per_serving"].(map[string]any)["calories"] != float64(150) {
		t.Fatal("wrong portion", result)
	}
	label["unit_sizes"] = []gin.H{can}
	request(owner, "product", "beans", label, 1, 400)
	half["unit"] = "pouch"
	request(owner, "recipe", "soup", recipe, 1, 400)
	pouch := gin.H{"name": "pouch", "quantity": 200, "unit": "g"}
	label["unit_sizes"] = []gin.H{can, large, pouch}
	request(owner, "product", "beans", label, 1, 200)
	day := "2026-12-14"
	meal := gin.H{"day": day, "dish": "Soup", "slot": "lunch", "source": "cook", "diners": []string{"A"}, "recipe_key": "soup"}
	item := gin.H{"product_key": "beans", "name": "Beans", "quantity": 2, "unit": "box", "trip": day, "section": "Pantry"}
	week := gin.H{"monday": day, "cook": "A", "meals": []gin.H{meal}, "shopping": []gin.H{item}}
	request(owner, "week", day, week, 0, 400)
	item["unit"] = "pouch"
	request(owner, "week", day, week, 0, 200)
	pouch["quantity"] = 300
	request(owner, "product", "beans", label, 2, 400)
	pouch["quantity"] = 200
	request(owner, "product", "beans", label, 2, 200)
	if request(owner, "week", day, nil, 0, 200)["meal_nutrition"].(map[string]any)["0"].(map[string]any)["calories"] != float64(150) {
		t.Fatal("lost calculation")
	}
}

func TestRecipeLabelImports(t *testing.T) {
	setupTestDB(t)
	uid := createTestUser(t)
	request := productRequest(t)
	save := func(id string, rev int, key string, label gin.H, want int) map[string]any {
		t.Helper()
		recipe := gin.H{"name": "Banana", "servings": 2, "ingredients": []gin.H{{"name": "Banana", "quantity": 0.25, "unit": "kg", "product_key": id}}}
		payload := gin.H{"expected_revision": rev, "body": recipe, "new_products": gin.H{key: label}}
		c, w := newContext(uid, "PUT", "/", payload)
		c.Params = gin.Params{{Key: "owner", Value: fmt.Sprint(uid)}, {Key: "kind", Value: "recipe"}, {Key: "key", Value: "banana"}}
		th.AccountMealRecord(c)
		if w.Code != want {
			t.Fatalf("got %d, expected %d: %s", w.Code, want, w.Body.String())
		}
		if want != 200 {
			return nil
		}
		return decodeResponse(t, w)["data"].(map[string]any)
	}
	label := gin.H{"name": "Bananas, raw", "quantity": 100, "unit": "g", "nutrition": gin.H{"calories": 89, "protein": 1.09, "fat": 0.33, "carbs": 22.84, "fiber": 2.6}}
	save("banana", 0, "banana", gin.H{}, 400)
	save("banana", 0, "unrelated", label, 400)
	result := save("banana", 0, "banana", label, 200)
	if result["nutrition_per_serving"].(map[string]any)["calories"] != 111.25 {
		t.Fatal(result)
	}
	save("banana", 1, "banana", label, 200)
	save("new", 1, "new", label, 409)
	if request(uid, "product", "new", nil, 0, 200)["body"] != nil {
		t.Fatal("stale edit left an orphan")
	}
	label["quantity"] = 50
	save("banana", 2, "banana", label, 409)
	if request(uid, "product", "banana", nil, 0, 200)["revision"] != float64(1) {
		t.Fatal("existing label was changed")
	}
	label["unit"] = "ml"
	save("wrong", 2, "wrong", label, 400)
	if request(uid, "product", "wrong", nil, 0, 200)["body"] != nil {
		t.Fatal("invalid link persisted")
	}
}
