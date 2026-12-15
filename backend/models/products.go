package models

import (
	"math"
	"strings"
)

// A label describes the whole reference amount (e.g. 40 g or 1 egg).
// Unlike old manual portions every nutrient, including zero fiber, is explicit.
type Product struct {
	Section string `json:"section,omitempty"`
	Ingredient
	UnitSizes []Ingredient `json:"unit_sizes,omitempty"`
	Nutrition struct {
		Calories *float64 `json:"calories"`
		Protein  *float64 `json:"protein"`
		Carbs    *float64 `json:"carbs"`
		Fat      *float64 `json:"fat"`
		Fiber    *float64 `json:"fiber"`
	} `json:"nutrition"`
}

func (p Product) validProduct() bool {
	if len(p.Section) > 160 || !p.Ingredient.valid() || len(p.UnitSizes) > 32 {
		return false
	}
	if _, ok := p.StandardAmount(p.Quantity, p.Unit); !ok {
		return false
	}
	seen := map[string]bool{normalized(p.Unit): true, "g": true, "mg": true, "kg": true, "ml": true, "l": true, "each": true, "lb": true, "lbs": true, "oz": true}
	for _, size := range p.UnitSizes {
		name := normalized(size.Name)
		// Sizes point directly to the label's measurement family, never another package.
		if !size.valid() || seen[name] || !CompatibleUnits(size.Unit, p.Unit) {
			return false
		}
		if _, ok := p.StandardAmount(1, size.Name); !ok {
			return false
		}
		seen[name] = true
	}
	n := p.Nutrition
	return n.Fiber != nil && (&Portion{n.Calories, n.Protein, n.Carbs, n.Fat, *n.Fiber}).valid()
}

func normalized(unit string) string {
	return strings.ToLower(strings.Join(strings.Fields(unit), " "))
}

// Unknown measures (e.g. slices) must match exactly. Never infer density,
// package weight, or raw-to-cooked yield from a grocery name.
func measure(unit string) (string, float64) {
	u := normalized(unit)
	switch u {
	case "lb", "lbs":
		return "g", 453.59237
	case "oz":
		return "g", 28.349523125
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

type Amount struct {
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
}

// Resolve a package or a direct measurement to g, ml, or the product's count unit.
func (p Product) StandardAmount(quantity float64, unit string) (Amount, bool) {
	kind, factor := measure(unit)
	base, _ := measure(p.Unit)
	if kind != base {
		name := normalized(unit)
		for _, size := range p.UnitSizes {
			if normalized(size.Name) == name {
				kind, factor = measure(size.Unit)
				factor *= size.Quantity
				break
			}
		}
	}
	amount := quantity * factor
	if kind != base || math.IsInf(amount, 0) || math.IsNaN(amount) || (quantity > 0 && amount == 0) {
		return Amount{}, false
	}
	return Amount{amount, kind}, true
}

func (r Recipe) PerServing(products map[string]Product) *Portion {
	var totals [5]float64
	for _, ingredient := range r.Ingredients {
		if ingredient.ProductKey == nil {
			return nil
		}
		p, ok := products[*ingredient.ProductKey]
		if !ok {
			return nil
		}
		used, valid := p.StandardAmount(ingredient.Quantity, ingredient.Unit)
		if !valid {
			return nil
		}
		_, base := measure(p.Unit)
		ratio := used.Quantity / (p.Quantity * base)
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
