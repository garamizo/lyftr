package models

import (
	"net/url"
	"strings"
	"unicode/utf8"
)

// Purchases and cooked output open new lots. Consumption addresses an
// existing lot explicitly so two deliveries never share provenance.
type KitchenItem struct {
	Lot string `json:"lot"`
	Amount
	Name       string  `json:"name,omitempty"`
	ProductKey *string `json:"product_key,omitempty"`
	Location   string  `json:"location,omitempty"`
	Section    string  `json:"section,omitempty"`
	Expires    string  `json:"expires,omitempty"`
	PriceCents *int64  `json:"price_cents,omitempty"`
}
type KitchenEvent struct {
	Type       string        `json:"type"`
	Day        string        `json:"day"`
	Title      string        `json:"title,omitempty"`
	Notes      string        `json:"notes,omitempty"`
	Items      []KitchenItem `json:"items,omitempty"`
	Output     *KitchenItem  `json:"output,omitempty"`
	RecipeKey  *string       `json:"recipe_key,omitempty"`
	Cook       string        `json:"cook,omitempty"`
	ReceiptURL string        `json:"receipt_url,omitempty"`
	TotalCents *int64        `json:"total_cents,omitempty"`
	Currency   string        `json:"currency,omitempty"`
	Reverses   string        `json:"reverses,omitempty"`
	Review     string        `json:"review,omitempty"`
}
type KitchenNote struct {
	Day      string   `json:"day"`
	Title    string   `json:"title"`
	Notes    string   `json:"notes"`
	Lots     []string `json:"lots,omitempty"`
	EventKey *string  `json:"event_key,omitempty"`
	Expires  string   `json:"expires,omitempty"`
	Archived bool     `json:"archived,omitempty"`
}

func (n KitchenNote) Valid() bool {
	if !validDay(n.Day) || !validLabel(n.Title) || !validNote(n.Notes) || strings.TrimSpace(n.Notes) == "" || !validReference(n.EventKey) || len(n.Lots) > 200 || n.Expires != "" && !validDay(n.Expires) {
		return false
	}
	for _, lot := range n.Lots {
		if !mealKey.MatchString(lot) {
			return false
		}
	}
	return true
}
func (e KitchenEvent) Valid() bool {
	if !validDay(e.Day) || !validNote(e.Notes) || !validReference(e.RecipeKey) || len(e.Items) > 200 || e.Review != "" && !mealKey.MatchString(e.Review) {
		return false
	}
	if e.Type != "grocery" && (e.ReceiptURL != "" || e.TotalCents != nil || e.Currency != "") {
		return false
	}
	if e.Type != "cook" && (e.Output != nil || e.RecipeKey != nil || e.Cook != "") {
		return false
	}
	if e.Type == "undo" {
		return len(e.Items) == 0 && mealKey.MatchString(e.Reverses) && e.Review == "" && e.Title == ""
	}
	if e.Reverses != "" || !validLabel(e.Title) {
		return false
	}
	if e.Type == "skip" {
		return e.Review != "" && len(e.Items) == 0
	}
	if len(e.Items) == 0 {
		return false
	}
	switch e.Type {
	case "cook":
		if !validLabel(e.Cook) || e.Output == nil || e.Output.Unit != "portion" || e.Output.ProductKey != nil || e.Output.PriceCents != nil || e.Output.Name != e.Title {
			return false
		}
	case "grocery":
		if e.TotalCents != nil && *e.TotalCents < 0 || e.Currency != "" && (len(e.Currency) != 3 || strings.Trim(e.Currency, "ABCDEFGHIJKLMNOPQRSTUVWXYZ") != "") {
			return false
		}
		if e.ReceiptURL != "" {
			u, err := url.Parse(e.ReceiptURL)
			if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || len(e.ReceiptURL) > 2048 {
				return false
			}
		}
	case "adjust":
		if e.Review != "" {
			return false
		}
	default:
		return false
	}
	seen := map[string]bool{}
	check := func(i KitchenItem, newLot bool) bool {
		if !mealKey.MatchString(i.Lot) || seen[i.Lot] || !validLabel(i.Unit) || i.Quantity == 0 || e.Type != "adjust" && i.Quantity < 0 {
			return false
		}
		seen[i.Lot] = true
		if !newLot {
			return i.Name == "" && i.Location == "" && i.ProductKey == nil && i.Section == "" && i.Expires == "" && i.PriceCents == nil
		}
		return validLabel(i.Name) && validReference(i.ProductKey) && (i.Location == "fridge" || i.Location == "freezer" || i.Location == "pantry") && (i.Expires == "" || validDay(i.Expires)) && utf8.RuneCountInString(i.Section) <= 160 && (i.PriceCents == nil || *i.PriceCents >= 0)
	}
	for _, i := range e.Items {
		if !check(i, e.Type == "grocery") {
			return false
		}
	}
	return e.Output == nil || check(*e.Output, true)
}
