# Ritmo

Ritmo is a fork of [Lyftr](https://github.com/Cawlumm/lyftr). The web and mobile
apps use the Ritmo name. Existing app IDs, deep links, saved sessions and
the SQLite file (`lyftr.db`) stay compatible. The demo, release downloads,
Docker images and hosted docs below belong to the upstream Lyftr project.

## Household meal planning

Open **Food → Meal planner**. The web app can create a weekly menu, show
recipes, inventory and cooking history, and manage household access. Both
clients display meals, let you check off shopping and prep tasks and let
you log one serving to your private diary when nutrition is known. Check
your diary before logging again after a reload. The plugin can manage all
four record types, including shopping and prep inside the weekly plan.

Everyone starts with a personal plan. Under **Household**, generate a
single-use invitation for another registered user. It expires in 15 minutes.
Joining selects the owner's shared records, retains the guest's own plan and
revokes the guest's old plugin keys. Leaving restores their personal plan.
Disconnecting as owner removes guests and revokes keys and invitations.
Deleting the owner's account also deletes its shared meal records.

A key issued under **Household** can access only the owner's meal records
at `/api/v1/meal-agent`. Use HTTPS or a loopback connection. For local
provisioning the operator can run `./lyftr-api meal-key OWNER_ID writer`
inside the backend container and capture stdout privately. Issuing another
key of the same scope invalidates the previous one. Session routes live
under `/api/v1/planning`. Record writes use `PUT` with a full `body` and
`expected_revision`. Revision zero creates only. Reload on HTTP 409.

## Logging meals and ingredients

To calculate a recipe, open **Meal planner → Recipes**, expand a dish and
choose **Match USDA food** for each unlinked ingredient. Select the matching
preparation. For counts and volume, choose an applicable USDA portion or
supply the grams in one unit. **Save matches** adds the selected labels and
links them to the shared recipe in one transaction. You can save partial
progress. Once every ingredient has a link, Ritmo totals the full batch
and divides by the recipe's serving count. Linked menu meals use that result
unless they already have a manual nutrition override. Existing diary entries
keep their original values.

Under **Food → Log Food → Meals**, search the menu for the selected week,
prepared meals in stock, and saved recipes. Pick a dish and review how many
servings you ate. When nutrition is missing, enter the five values for one
serving. You can star the result for reuse. Logging updates only your diary.
It leaves the shared recipe and kitchen balances unchanged.

For ingredients, open **Log Food → Search → USDA foods** and choose the
matching preparation, such as raw or cooked. Enter the weight in grams.
**Packaged foods** and barcode scans still use Open Food Facts. Meals and
USDA searches run locally in the app after loading the relevant data.

The ingredient index comes from [USDA FoodData Central](https://fdc.nal.usda.gov/download-datasets/)
SR Legacy, April 2018 ([public domain, CC0](https://fdc.nal.usda.gov/api-guide/)).
It includes foods with all five diary nutrients per 100 g. To reproduce it,
download the SR Legacy CSV archive and run
`python3 scripts/import_usda.py /path/to/FoodData_Central_sr_legacy_food_csv_2018-04.zip`.

<p align="center">
  <b>Self-hosted, mobile-first workout &amp; nutrition tracker.</b><br />
  Free, open source, and yours to run — own your data.
</p>

<p align="center">
  <a href="https://lyftr-demo.fly.dev">Live demo</a> ·
  <a href="https://lyftr-app.pages.dev">Docs</a> ·
  <a href="https://github.com/Cawlumm/lyftr/releases">Download APK</a> ·
  <a href="https://discord.gg/hfFWsrebQA">Discord</a>
</p>

<!-- include_prereleases is load-bearing: every release ships prerelease:true (see
     eas-build.yml), so nothing is marked "latest" and the plain badge renders
     "no releases or repo not found". Same reason the links above point at /releases
     rather than /releases/latest, which 302s to the list anyway. -->
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Beta" />
  <a href="https://github.com/Cawlumm/lyftr/stargazers"><img src="https://img.shields.io/github/stars/Cawlumm/lyftr?style=flat&color=f0a830" alt="GitHub stars" /></a>
  <a href="https://selfh.st/weekly/2026-04-24/"><img src="https://img.shields.io/badge/Featured%20in-selfh.st-6366f1" alt="Featured in selfh.st" /></a>
  <a href="https://github.com/Cawlumm/lyftr/releases"><img src="https://img.shields.io/github/v/release/Cawlumm/lyftr?include_prereleases&label=Android&logo=android&logoColor=white&color=3ddc84" alt="Android APK" /></a>
  <img src="https://img.shields.io/badge/iOS-planned-black?logo=apple&logoColor=white" alt="iOS planned" />
</p>

---

## What is Ritmo?

A workout tracker you fully own. Log workouts, build reusable programs, run a guided gym session with
a rest timer, and track nutrition and bodyweight — all self-hosted and lightweight, with your data in
a single SQLite file on your server.

No subscription. No lock-in. No "your export is a Pro feature."

## Features

| | |
|---|---|
| 🏋️ **Workouts** | 800+ exercise library, program builder, guided active mode |
| 📱 **Gym Mode** | Full-screen, one exercise at a time, with a rest timer |
| 📈 **Progress** | Personal records, progression charts, muscle diagrams, dashboard |
| 🍎 **Nutrition** | Calories, macros, barcode scan, food search |
| ⚖️ **Weight** | Trend graph, lbs / kg across all data |
| 🔒 **Yours** | Self-hosted — a single SQLite file, all data on your server |

_Planned: PWA · Strong/Hevy CSV import · iOS app._

<p align="center">
  <img src="docs/screenshots/workouts-mobile.png" width="150" alt="Workouts" />
  <img src="docs/screenshots/active-workout-mobile.png" width="150" alt="Active workout" />
  <img src="docs/screenshots/gym-mode-overview-mobile.png" width="150" alt="Gym Mode" />
  <img src="docs/screenshots/programs-mobile.png" width="150" alt="Programs" />
  <img src="docs/screenshots/settings-mobile.png" width="150" alt="Settings" />
</p>

## Quick start

No clone, no build — just Docker:

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Cawlumm/lyftr/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/Cawlumm/lyftr/main/.env.example
# set a strong JWT_SECRET in .env, then pull the prebuilt images and start:
docker compose pull && docker compose up -d
```

Open `http://localhost` and create your account.

📖 **Full guide** — configuration, HTTPS, backups, the mobile app, and troubleshooting live in the
**[docs → lyftr-app.pages.dev](https://lyftr-app.pages.dev)**.

## Try it

- **Live demo** — [lyftr-demo.fly.dev](https://lyftr-demo.fly.dev) · `demo@lyftr.local` / `password123` (resets hourly; that account is demo-only — your own install has no default login)
- **Android** — [download the APK](https://github.com/Cawlumm/lyftr/releases) from the newest release, then point it at your server ([mobile docs](https://lyftr-app.pages.dev/mobile/)). iOS is planned.

## Roadmap

- [x] Workouts, programs, gym mode, rest timer
- [x] Exercise PRs, progression charts, dashboard
- [x] Weight + nutrition tracking
- [x] Docker deploy · Android app · docs site
- [ ] PWA · Strong/Hevy CSV import · iOS app · hosted option

## Tech stack

Go · Gin · SQLite — React · TypeScript · Tailwind · Vite (web) — React Native · Expo (mobile) —
Astro · Starlight (docs) — Docker · nginx.

## Contributing

Bug reports, feature requests, and PRs are welcome — open an issue before large changes. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) for setup and conventions, and [docs/TESTING.md](docs/TESTING.md)
for how the test suite is organised.

> **Beta** — actively built, expect rough edges and frequent updates. The software equivalent of
> going to the gym for the first time.

## Support

Lyftr is free and open source under the MIT license — run it on your own hardware, no subscription.

The most useful things you can do are free: file a reproducible bug report, fix a doc page that was
wrong, or tell another self-hoster it exists.

If you'd rather help with the running costs, sponsorship covers the demo server (~$4/month) and the
developer accounts Lyftr needs to reach more platforms — the iOS app is blocked on a $99/year Apple
Developer account, not on the code.

[Sponsor on GitHub](https://github.com/sponsors/Cawlumm) · [All the ways to help](https://lyftr-app.pages.dev/support/)

## License

[MIT](LICENSE)
