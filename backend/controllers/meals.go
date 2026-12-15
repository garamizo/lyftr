package controllers

import (
	"database/sql"
	"time"

	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/Cawlumm/lyftr-backend/utils"
	"github.com/gin-gonic/gin"
)

func (h *Handler) Household(c *gin.Context) {
	home, err := h.s.Meals.Household(middleware.UserID(c))
	if errors.Is(err, sql.ErrNoRows) {
		utils.Unauthorized(c, "Sign in again.")
		return
	}
	if !utils.DBError(c, err) {
		utils.OK(c, home)
	}
}

func (h *Handler) MealCredential(c *gin.Context) {
	purpose := c.Param("purpose")
	if purpose != "reader" && purpose != "writer" && purpose != "invite" {
		utils.BadRequest(c, "Choose invite, reader or writer.")
		return
	}
	uid := middleware.UserID(c)
	if c.Request.Method == http.MethodDelete {
		if !utils.DBError(c, h.s.Meals.Revoke(uid, purpose)) {
			utils.OK(c, true)
		}
		return
	}
	secret, err := h.s.Meals.NewCredential(uid, purpose)
	if errors.Is(err, sql.ErrNoRows) {
		utils.Forbidden(c, "Only the household owner can do that.")
		return
	}
	if !utils.DBError(c, err) {
		c.Header("Cache-Control", "no-store")
		utils.Created(c, gin.H{"secret": secret})
	}
}

func (h *Handler) JoinHousehold(c *gin.Context) {
	var req struct {
		Code string `json:"code"`
	}
	if c.ShouldBindJSON(&req) != nil || len(req.Code) != 48 {
		utils.BadRequest(c, "Enter a valid invitation code.")
		return
	}
	err := h.s.Meals.Join(middleware.UserID(c), req.Code)
	if errors.Is(err, sql.ErrNoRows) {
		utils.BadRequest(c, "Invalid or expired invitation.")
		return
	}
	if errors.Is(err, stores.ErrHousehold) {
		utils.Conflict(c, "Disconnect from the current household or check the invitation.")
		return
	}
	if !utils.DBError(c, err) {
		h.Household(c)
	}
}

func (h *Handler) DisconnectHousehold(c *gin.Context) {
	if !utils.DBError(c, h.s.Meals.Disconnect(middleware.UserID(c))) {
		h.Household(c)
	}
}

// Mounted only on agent record routes. A meal key is never a user session.
func (h *Handler) AuthenticateMealAgent(c *gin.Context) {
	secret, ok := strings.CutPrefix(c.GetHeader("Authorization"), "Bearer ")
	if !ok || len(secret) != 48 {
		utils.Unauthorized(c, "Meal key required.")
		return
	}
	owner, err := h.s.Meals.ResolveKey(secret, c.Request.Method != http.MethodGet)
	if errors.Is(err, sql.ErrNoRows) {
		utils.Forbidden(c, "Meal key missing access or revoked.")
		return
	}
	if utils.DBError(c, err) {
		return
	}
	h.mealRecord(c, owner)
}

func (h *Handler) AccountMealRecord(c *gin.Context) {
	home, err := h.s.Meals.Household(middleware.UserID(c))
	if errors.Is(err, sql.ErrNoRows) {
		utils.Unauthorized(c, "Sign in again.")
		return
	}
	if utils.DBError(c, err) {
		return
	}
	// A stale screen must never write its plan to a newly selected household.
	if c.Param("owner") != strconv.FormatInt(home.Owner, 10) {
		utils.Forbidden(c, "Reload the household before continuing.")
		return
	}
	h.mealRecord(c, home.Owner)
}

func (h *Handler) mealRecord(c *gin.Context, owner int64) {
	c.Header("Cache-Control", "no-store")
	kind, key := c.Param("kind"), c.Param("key")
	if kind == "review" && key != "" && c.Request.Method == http.MethodGet {
		if _, err := time.Parse(time.DateOnly, key); err != nil {
			utils.BadRequest(c, "Use a local calendar date.")
			return
		}
		review, err := h.s.Meals.Review(owner, key)
		if !utils.DBError(c, err) {
			utils.OK(c, review)
		}
		return
	}
	if key == "" {
		limit, e1 := strconv.Atoi(c.DefaultQuery("limit", "50"))
		offset, e2 := strconv.Atoi(c.DefaultQuery("offset", "0"))
		q := c.Query("query")
		if e1 != nil || e2 != nil || limit < 1 || limit > 100 || offset < 0 || len(q) > 1024 || !(kind == "event" || kind == "note" || kind == "product" || kind == "stock" || kind == "recipe" || kind == "week" || kind == "cooking") {
			utils.BadRequest(c, "Invalid meal record filter.")
			return
		}
		if kind == "stock" && c.Query("available") == "1" {
			kind = "available"
		}
		rows, err := h.s.Meals.List(owner, kind, q, limit+1, offset)
		if utils.DBError(c, err) {
			return
		}
		var next any
		if len(rows) > limit {
			next = offset + limit
			rows = rows[:limit]
		}
		utils.OK(c, gin.H{"records": rows, "next_offset": next})
		return
	}
	if !models.ValidMealKey(kind, key) {
		utils.BadRequest(c, "Invalid key. Weeks must start on Monday.")
		return
	}
	if c.Request.Method == http.MethodGet {
		record, err := h.s.Meals.Get(owner, kind, key)
		if errors.Is(err, sql.ErrNoRows) {
			utils.OK(c, stores.MealRecord{Key: key})
			return
		}
		if !utils.DBError(c, err) {
			utils.OK(c, record)
		}
		return
	}
	var req struct {
		Expected *int64                     `json:"expected_revision"`
		Products map[string]json.RawMessage `json:"new_products"`
		Body     json.RawMessage            `json:"body"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || req.Expected == nil || *req.Expected < 0 {
		utils.BadRequest(c, "Provide the complete record body and its expected revision.")
		return
	}
	body, err := models.MealBody(kind, key, req.Body)
	if err != nil {
		utils.BadRequest(c, "Check the meal fields, quantities, dates and duplicate diners.")
		return
	}
	actor := "agent"
	if c.Param("owner") != "" {
		actor = "member-" + strconv.FormatInt(middleware.UserID(c), 10)
	}
	if len(req.Products) > 0 && (kind != "recipe" || len(req.Products) > 100) {
		utils.BadRequest(c, "Only recipes can import ingredient labels.")
		return
	}
	record, err := h.s.Meals.SaveWithProducts(owner, kind, key, body, *req.Expected, actor, req.Products)
	if errors.Is(err, stores.ErrLabelConflict) {
		utils.Conflict(c, "This product has a different label. Reload the recipe and check the existing product.")
		return
	}
	if errors.Is(err, stores.ErrKitchen) {
		utils.Conflict(c, "Check the batch, available quantity, event key and undo history. Reload before retrying.")
		return
	}
	if errors.Is(err, stores.ErrUnitInUse) {
		utils.BadRequest(c, "That package size is in use. Keep it and add a size with a different name.")
		return
	}
	if errors.Is(err, stores.ErrProductLink) {
		utils.BadRequest(c, "Use a product in this household and a compatible unit. Use a new product key to change unit types.")
		return
	}
	if errors.Is(err, sql.ErrNoRows) {
		utils.Conflict(c, "Revision conflict. Reload the latest record.")
		return
	}
	if !utils.DBError(c, err) {
		utils.OK(c, record)
	}
}
