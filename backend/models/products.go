package models

import (
	"math"
	"strings"
)

// A label describes the whole reference amount (e.g. 40 g or 1 egg).
// Unlike old manual portions every nutrient, including zero fiber, is explicit.
type Product struct {
	Ingredient
	Nutrition struct {
		Calories *float64 `json:"calories"`
		Protein  *float64 `json:"protein"`
		Carbs    *float64 `json:"carbs"`
		Fat      *float64 `json:"fat"`
		Fiber    *float64 `json:"fiber"`
	} `json:"nutrition"`
}

func (p Product) validProduct() bool {
	n := p.Nutrition
	return p.Ingredient.valid() && n.Fiber != nil && (&Portion{n.Calories, n.Protein, n.Carbs, n.Fat, *n.Fiber}).valid()
}

// Unknown measures (e.g. slices) must match exactly. Never infer density,
// package weight, or raw-to-cooked yield from a grocery name.
func measure(unit string) (string, float64) {
	u := strings.ToLower(strings.TrimSpace(unit))
	switch u {
	case "mg":
		return "g", 0.001
	case "kg":
		return "g", 1000
	case "l":
		return "ml", 1000
	default:
		return u, 1
	}
}

func CompatibleUnits(a, b string) bool {
	x, _ := measure(a)
	y, _ := measure(b)
	return x == y
}

func (r Recipe) PerServing(products map[string]Product) *Portion {
	var totals [5]float64
	for _, ingredient := range r.Ingredients {
		if ingredient.ProductKey == nil {
			return nil
		}
		p, ok := products[*ingredient.ProductKey]
		if !ok || !CompatibleUnits(ingredient.Unit, p.Unit) {
			return nil
		}
		_, used := measure(ingredient.Unit)
		_, base := measure(p.Unit)
		ratio := ingredient.Quantity * used / (p.Quantity * base)
		if ratio <= 0 || math.IsInf(ratio, 0) || math.IsNaN(ratio) {
			return nil
		}
		n := p.Nutrition
		for i, v := range []*float64{n.Calories, n.Protein, n.Carbs, n.Fat, n.Fiber} {
			totals[i] += *v * ratio
		}
	}
	for i, v := range totals {
		// Round only after summing the full recipe and dividing by its yield.
		v = math.Round(v/float64(r.Servings)*100) / 100
		if math.IsInf(v, 0) || math.IsNaN(v) {
			return nil
		}
		totals[i] = v
	}
	return &Portion{&totals[0], &totals[1], &totals[2], &totals[3], totals[4]}
}
