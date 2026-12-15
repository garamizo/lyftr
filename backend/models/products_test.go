package models

import "testing"

func TestProductSpecificAmounts(t *testing.T) {
	for _, tc := range []struct {
		label string
		size  Ingredient
		count float64
		want  Amount
	}{
		{"ml", Ingredient{"can", "L", 0.33}, 2, Amount{660, "ml"}},
		{"g", Ingredient{"can", "kg", 0.1}, 3, Amount{300, "g"}},
		{"each", Ingredient{"carton", "each", 12}, 0.5, Amount{6, "each"}},
		{"ml", Ingredient{"bottle", "ml", 750}, 0, Amount{0, "ml"}},
	} {
		product := Product{Ingredient: Ingredient{"Test", tc.label, 1}, UnitSizes: []Ingredient{tc.size}}
		got, ok := product.StandardAmount(tc.count, tc.size.Name)
		if !ok || got != tc.want {
			t.Errorf("%s: got %+v, want %+v", tc.size.Name, got, tc.want)
		}
	}
}
