package models

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Ingredient struct {
	Name     string  `json:"name"`
	Unit     string  `json:"unit"`
	Quantity float64 `json:"quantity"`
}
type LinkedIngredient struct {
	Ingredient
	ProductKey *string `json:"product_key,omitempty"`
}
type Recipe struct {
	ImageURL     string             `json:"image_url,omitempty"`
	YieldAmount  *Amount            `json:"yield_amount,omitempty"`
	Name         string             `json:"name"`
	Servings     int                `json:"servings"`
	Ingredients  []LinkedIngredient `json:"ingredients"`
	Instructions string             `json:"instructions"`
}

// Only clients displaying the recipe fetch the optional photo.
func (r Recipe) valid() bool {
	if !validLabel(r.Name) || r.Servings < 1 || r.Servings > 1000 || len(r.Ingredients) == 0 || len(r.Ingredients) > 100 || utf8.RuneCountInString(r.Instructions) > 64000 {
		return false
	}
	if y := r.YieldAmount; y != nil && (y.Quantity <= 0 || !validLabel(y.Unit)) {
		return false
	}
	if r.ImageURL != "" {
		u, err := url.Parse(r.ImageURL)
		if err != nil || len(r.ImageURL) > 2048 || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || strings.ContainsAny(r.ImageURL, " \\") {
			return false
		}
	}
	for _, i := range r.Ingredients {
		if !i.valid() || !validReference(i.ProductKey) {
			return false
		}
	}
	return true
}

type Stock struct {
	Section    string   `json:"section,omitempty"`
	Expires    string   `json:"expires,omitempty"`
	Prepared   bool     `json:"prepared,omitempty"`
	RecipeKey  *string  `json:"recipe_key,omitempty"`
	ProductKey *string  `json:"product_key,omitempty"`
	Name       string   `json:"name"`
	Unit       string   `json:"unit"`
	Quantity   *float64 `json:"quantity"`
	Location   string   `json:"location"`
	AsOf       string   `json:"as_of"`
	Notes      string   `json:"notes"`
}
type Cooking struct {
	Day       string  `json:"day"`
	Dish      string  `json:"dish"`
	Cook      string  `json:"cook"`
	Servings  int     `json:"servings"`
	RecipeKey *string `json:"recipe_key"`
	Notes     string  `json:"notes"`
}
type Portion struct {
	Calories *float64 `json:"calories"`
	Protein  *float64 `json:"protein"`
	Carbs    *float64 `json:"carbs"`
	Fat      *float64 `json:"fat"`
	Fiber    float64  `json:"fiber"`
}
type PlannedMeal struct {
	Day       string   `json:"day"`
	Slot      string   `json:"slot"`
	Diners    []string `json:"diners"`
	Dish      string   `json:"dish"`
	Source    string   `json:"source"`
	RecipeKey *string  `json:"recipe_key"`
	Nutrition *Portion `json:"nutrition,omitempty"`
}
type Purchase struct {
	LinkedIngredient
	Trip      string `json:"trip"`
	Section   string `json:"section"`
	Purchased bool   `json:"purchased"`
}
type Prep struct {
	Cooking bool   `json:"cooking,omitempty"`
	Day     string `json:"day"`
	Time    string `json:"time"`
	Task    string `json:"task"`
	Done    bool   `json:"done"`
}
type Week struct {
	Targets  map[string]Portion `json:"targets,omitempty"`
	Monday   string             `json:"monday"`
	Cook     string             `json:"cook"`
	Meals    []PlannedMeal      `json:"meals"`
	Shopping []Purchase         `json:"shopping"`
	Prep     []Prep             `json:"prep"`
	Notes    string             `json:"notes"`
}

var mealKey = regexp.MustCompile("^[a-z0-9][a-z0-9_-]{0,79}$")

func ValidMealKey(kind, key string) bool {
	if kind == "week" {
		d, err := time.Parse(time.DateOnly, key)
		return err == nil && d.Weekday() == time.Monday && d.Year() > 0
	}
	return (kind == "event" || kind == "note" || kind == "product" || kind == "recipe" || kind == "stock" || kind == "cooking") && mealKey.MatchString(key)
}
func validLabel(s string) bool      { return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= 160 }
func validNote(s string) bool       { return utf8.RuneCountInString(s) <= 4000 }
func validDay(s string) bool        { d, e := time.Parse(time.DateOnly, s); return e == nil && d.Year() > 0 }
func validReference(k *string) bool { return k == nil || mealKey.MatchString(*k) }
func (i Ingredient) valid() bool    { return validLabel(i.Name) && validLabel(i.Unit) && i.Quantity > 0 }
func (p *Portion) valid() bool {
	if p == nil {
		return true
	}
	for _, n := range []*float64{p.Calories, p.Protein, p.Carbs, p.Fat, &p.Fiber} {
		if n == nil || *n < 0 {
			return false
		}
	}
	return true
}
func (w *Week) valid(key string) bool {
	if key != w.Monday || !validLabel(w.Cook) || !validNote(w.Notes) || len(w.Meals) < 1 || len(w.Meals) > 100 || len(w.Shopping) > 200 || len(w.Prep) > 100 {
		return false
	}
	if len(w.Targets) > 20 {
		return false
	}
	for name, p := range w.Targets {
		if !validLabel(name) || !p.valid() {
			return false
		}
	}
	monday, _ := time.Parse(time.DateOnly, key)
	inRange := func(day string, start int) bool {
		d, err := time.Parse(time.DateOnly, day)
		return err == nil && !d.Before(monday.AddDate(0, 0, start)) && d.Before(monday.AddDate(0, 0, 7))
	}
	occupied := map[[3]string]bool{}
	for _, m := range w.Meals {
		if !inRange(m.Day, 0) || !validLabel(m.Dish) || len(m.Diners) < 1 || len(m.Diners) > 20 || !validReference(m.RecipeKey) || !m.Nutrition.valid() {
			return false
		}
		if m.Source == "skip" && (m.Nutrition != nil || m.RecipeKey != nil) {
			return false
		}
		switch m.Slot {
		case "breakfast", "lunch", "dinner":
		default:
			return false
		}
		switch m.Source {
		case "cook", "leftovers", "freezer", "out", "provided", "assembly", "skip":
		default:
			return false
		}
		for _, d := range m.Diners {
			slot := [3]string{m.Day, m.Slot, strings.ToLower(strings.TrimSpace(d))}
			if !validLabel(d) || occupied[slot] {
				return false
			}
			occupied[slot] = true
		}
	}
	for _, p := range w.Shopping {
		if !p.valid() || !validReference(p.ProductKey) || !validLabel(p.Section) || !inRange(p.Trip, -7) {
			return false
		}
	}
	for _, p := range w.Prep {
		if _, err := time.Parse("15:04", p.Time); err != nil || len(p.Time) != 5 || !validLabel(p.Task) || !inRange(p.Day, -7) {
			return false
		}
	}
	if w.Prep == nil {
		w.Prep = []Prep{}
	}
	if w.Shopping == nil {
		w.Shopping = []Purchase{}
	}
	return true
}

// Validate non-MCP clients too. Re-encode canonical field names before storing.
func MealBody(kind, key string, body json.RawMessage) (json.RawMessage, error) {
	invalid := errors.New("invalid meal record")
	if !ValidMealKey(kind, key) {
		return nil, invalid
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	switch kind {
	case "event":
		var e KitchenEvent
		if dec.Decode(&e) == nil && e.Valid() {
			return json.Marshal(e)
		}
	case "note":
		var n KitchenNote
		if dec.Decode(&n) == nil && n.Valid() {
			return json.Marshal(n)
		}
	case "product":
		var p Product
		if dec.Decode(&p) == nil && p.validProduct() {
			return json.Marshal(p)
		}
	case "stock":
		var s Stock
		if dec.Decode(&s) != nil || !validReference(s.ProductKey) || !validLabel(s.Name) || !validLabel(s.Unit) || s.Quantity == nil || *s.Quantity < 0 || !validDay(s.AsOf) || !validNote(s.Notes) || s.Expires != "" && !validDay(s.Expires) || utf8.RuneCountInString(s.Section) > 160 || !validReference(s.RecipeKey) || s.Prepared && (s.ProductKey != nil || s.Unit != "portion") || !s.Prepared && s.RecipeKey != nil {
			return nil, invalid
		}
		switch s.Location {
		case "fridge", "freezer", "pantry":
			return json.Marshal(s)
		}
	case "recipe":
		var r Recipe
		if dec.Decode(&r) == nil && r.valid() {
			return json.Marshal(r)
		}
	case "cooking":
		var b Cooking
		if dec.Decode(&b) == nil && validLabel(b.Cook) && validLabel(b.Dish) && b.Servings > 0 && b.Servings <= 1000 && validDay(b.Day) && validReference(b.RecipeKey) && validNote(b.Notes) {
			return json.Marshal(b)
		}
	case "week":
		var w Week
		if dec.Decode(&w) == nil && w.valid(key) {
			return json.Marshal(w)
		}
	}
	return nil, invalid
}
