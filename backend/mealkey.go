package main

import (
	"fmt"
	"os"
	"strconv"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
)

// For unattended local installs, stdout is only the new meal credential.
func runMealKey(args []string) int {
	if len(args) != 2 || (args[1] != "reader" && args[1] != "writer") {
		fmt.Fprintln(os.Stderr, "usage: lyftr-api meal-key OWNER_ID reader|writer")
		return 2
	}
	uid, err := strconv.ParseInt(args[0], 10, 64)
	if err != nil || uid <= 0 {
		return 2
	}
	config.Load()
	db.Connect()
	defer db.DB.Close()
	key, err := stores.New(db.DB).Meals.NewCredential(uid, args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not issue a key. Check the household owner ID.")
		return 1
	}
	fmt.Println(key)
	return 0
}
