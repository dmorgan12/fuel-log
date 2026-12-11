# Fuel Log

A small, private food and fitness log that installs to a phone's home screen. Static HTML/CSS/vanilla JS on GitHub Pages: no build step, no backend, no account, no analytics.

**Live app:** https://dmorgan12.github.io/fuel-log/

All personal data (diary, weigh-ins, notes, settings) is stored in the browser's `localStorage` on the device. Nothing personal is in this repo. Seed foods and recipes in `js/seed.js` are plain nutrition data.

## Features

- **Day selection (MyFitnessPal style)**: a large left-aligned "Today ▾" title that opens a month calendar sheet, a Sunday to Saturday week strip of check circles (filled with a check on days with food logged, outlined when empty, a tiny dot above today's letter, a subtle highlight on the selected day), ‹ › arrows or a swipe on the strip to move a week, and a swipe on the diary to move one day. A flame with the logging streak sits to the right of the strip. A quiet navy theme is the default (light available in Settings).
- **Compact diary**: a Calories card (eaten / goal, left, thin blue bar) and a separate Macros card (Carbs, Fat, Protein with thin bars), Protein ideas collapsed, and meal cards with an icon, a ••• menu and a pill Log button. Secondary tools (Quick add calories, Copy yesterday's day, Paste assistant link, Import day, Share day, Sync) live in the ⋯ menu at the top right. Smaller type overall (14 px body, 12 px secondary).
- **Diary**: Breakfast, Lunch, Dinner and Snacks for any date. Add, edit, delete, change servings, move an entry to another meal or another day. Copy one meal or the whole day from yesterday, or copy a meal to another day. Undo after deletes and moves.
- **Goals**: calories, protein, carbs and fat with a calorie ring, macro bars, what's left, and flags for days under the calorie or protein floor. Editable in Settings.
- **Food search**: Open Food Facts (branded and packaged foods), USDA FoodData Central (generic foods with common portions), barcode lookup with the camera (`BarcodeDetector`) or by typing the number, plus My Foods, Recent, Frequent and Recipes. Quick add for calories and macros.
- **Recipes**: ingredient lines with per-serving math, an optional second size (for example "1 loaf = 12 slices"), saved as a food.
- **Weight**: weigh-ins, a trend chart with a 7-day average, and the weekly change.
- **Water** counter, **notes** for each day, and **exercise** (type, minutes, optional Garmin calories). Exercise calories are shown but not added to the goal unless you turn that on in Settings.
- **Progress**: a weekly summary (Monday to Sunday) with average calories and protein, protein-goal and floor days, and weight trend. On Mondays it also shows as a check-in card on the diary. Also streaks, and a 14-day calorie chart.
- **Protein-gap helper**: "X g protein left" with one-tap, high-protein picks from your frequent foods and My Foods.
- **Bot logging** with quick-add links, Import day by pasting JSON, and full JSON backup and restore (merge or replace).
- Works offline (service worker), light and dark mode, installable (manifest and icons).

## Quick-add links (for assistants)

An assistant can log food without signing in anywhere by sending a link:

```
https://dmorgan12.github.io/fuel-log/#add=<base64url(JSON)>
```

Opening the link shows a confirm screen. Nothing is saved until the user taps **Add**.

### JSON format

```json
{
  "id": "cfa-lunch-2026-12-08",
  "date": "2026-12-08",
  "meal": "lunch",
  "items": [
    { "name": "Grilled Nuggets, 12 ct", "brand": "Chick-fil-A", "serving": "12 ct (142 g)",
      "servings": 1, "kcal": 200, "protein": 38, "carbs": 2, "fat": 4.5 }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `items[].name` | yes | Up to 120 characters. |
| `items[].kcal`, `protein`, `carbs`, `fat` | kcal or macros | Values are **per serving** in kcal and grams. If `kcal` is missing it's computed as 4P + 4C + 9F. Aliases: `calories`/`cal`, `p`, `c`, `f`. |
| `items[].servings` | no | Default 1. Totals = per-serving values × servings. Alias `qty`. |
| `items[].serving` | no | Label such as `"1 cup"`. Default `"1 serving"`. |
| `items[].meal` | no | Overrides the top-level meal for that item. |
| `items[].brand`, `items[].estimate` | no | `estimate: true` shows an "est" badge. |
| `date` | no | `YYYY-MM-DD`, `"today"`, `"yesterday"`, or a negative day offset such as `-2`. Default today. |
| `meal` | no | `breakfast`, `lunch`, `dinner`, `snacks` (or `snack`). Default: the meal that fits the current time. |
| `id` | no | Any string. If a link with the same id was already added on this device, the confirm screen warns before adding again. Without an id, a hash of the payload is used. |
| `note` | no | Appended to that day's notes. |
| `water` | no | Number of glasses to add. |
| `exercise` | no | `{ "type": "Run", "minutes": 25, "kcal": 280 }`, or an array of those. |

To log several days at once, send an array of these objects, or `{ "days": [ ... ] }`.

**Encoding**: UTF-8 JSON, then base64, then make it URL-safe by replacing `+` with `-` and `/` with `_` and removing trailing `=`. Standard base64 also decodes.

```js
// Browser or Node 18+
const b64url = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const link = 'https://dmorgan12.github.io/fuel-log/#add=' + b64url(JSON.stringify(payload));
```

```python
import base64, json
link = "https://dmorgan12.github.io/fuel-log/#add=" + base64.urlsafe_b64encode(
    json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
```

**Paste assistant link** reads the clipboard when tapped and finds a Fuel Log link anywhere in the copied text, or in a copied hyperlink. If there isn't one, it opens the Import day box.

**iPhone note**: iOS keeps a home-screen web app's storage separate from Safari. A link tapped in a chat opens in Safari. If the user logs in the home-screen app, they tap **Copy for app** on the confirm screen, then **Paste assistant link** in the app. The same JSON can also be pasted with **Import day**.

## Tabs (floating bottom bar)

A floating, translucent pill with **Today**, **Progress**, **Workouts** and **More**, plus a round blue **+** on the right that opens Add food.

- **Today**: the diary. Under the macros card is a subtle **protein pace** line (grams still needed to reach the 180 g floor and the 200 g goal, plus a pace hint based on the time of day between 6:00 and 21:00) and up to 3 one-tap suggestions from your frequent foods. An **Exercise** section lists activities with minutes and kcal burned; add one with **Add exercise**. Burned calories are shown but do **not** raise the calorie limit, so "left" = goal − food. A setting, **Add exercise calories back to my calorie goal**, is off by default. At the bottom are small **On shift** and "workout →" links.
- **On shift** (24-hour paramedic shifts): a one-tap day tag, also in the ⋯ diary menu. It switches that day to a compact shift view with one-tap saved-meal buttons. A shift day counts for the logging streak if anything at all is logged on it (food, water, note, exercise, workout, weigh-in).
- **Saved meals**: a meal's ••• menu → **Save … as a saved meal**. Log a saved meal with one tap from Add food → **Saved meals**, from a meal's ••• menu → **Log a saved meal**, or from the shift view. Preloaded: Usual breakfast, CFA usual, Yogurt bowl.
- **Copy yesterday's meal**: a meal's ••• menu → **Copy … from yesterday**, or swipe right on that meal card.
- **Favorites**: Add food → **Favorites**, grouped (Home recipes, Chick-fil-A). Preloaded with Lizzie's Bread, the raisin cookie and the Chick-fil-A items. Star any saved food from its sheet.
- **Progress**: a "This week" overview (Sunday–Saturday average kcal vs goal, average protein, days logged, streak, weight change), then charts each with **Week / Month / 3M / Year**: calories per day vs goal and floor with the average, macros in grams and % of calories vs goal %, calories by meal (donut), days hitting the floors with goal-hit %, protein per day, top foods by calories and by protein, and the weight trend (7-day average, 0.1 lb). A Sunday–Saturday weekly review lists the last 4 weeks. Charts are hand-rolled SVG (`js/charts.js`).
- **Workouts**: calories burned (today, week, weekly bars), training load (minutes per week), weight (log + 7-day trend), lifts (history per lift, Epley estimated 1RM trend, PRs; preloaded with the Dec 7 front squat, crossbody cable lat pulldown, split squat and reverse lunge), miles run per week with pace, heart-rate zones 1–5 per week and per workout, resting HR and VO₂max, the workout log with a Done checkmark and Everyday Heroes session number, and a workouts-per-week streak. The tab is interactive: a Sunday–Saturday week strip (‹ ›, swipe, tap a day) with a weekly summary, filters (All, EH #1–7, Runs, Lifts; this week or all time), tap a workout to expand moves/sets/weights, run splits, zones, minutes and kcal (edit, mark done, delete), a searchable lift list where tapping a lift opens its progression chart (weight, est. 1RM, volume) and PRs, and tapping any weekly bar jumps to that week. Data comes from manual entry or the assistant inbox. There is no Garmin API.

## Barcode scanner

**Add food → Scan barcode** opens the rear camera. Browsers with the native `BarcodeDetector` API (Android Chrome and others) use it first. Everywhere else, including iPhone Safari and the iPhone home-screen app, the app loads a bundled copy of [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (ZXing-C++, MIT) from `vendor/zxing-wasm/`. It is downloaded only when the scanner opens, and never from a CDN. A flashlight button appears if the camera supports torch. EAN-13, UPC-A, UPC-E and EAN-8 are read. The camera stops when a code is read, when you cancel or close the sheet, or when the app goes to the background. Typing the barcode number always works.

## Assistant sync (automatic bot logging)

Besides quick-add links, assistants can write to a **private (secret) GitHub gist** that the app reads. Payloads appear in the diary on their own when the app is opened or comes back to the foreground, or when you tap **Sync**.

- Inbox: a secret gist owned by `dmorgan12` with one file, `fuel-inbox.json`:
  ```json
  { "version": 1, "payloads": [
    { "createdAt": "2026-12-08T20:00:00.000Z", "id": "bot-20261208-abc123", "date": "2026-12-08", "meal": "lunch",
      "items": [ { "name": "Grilled Nuggets, 12 ct", "servings": 1, "kcal": 200, "protein": 38, "carbs": 2, "fat": 4.5 } ] }
  ] }
  ```
  Payloads use the same format as quick-add links. **Each payload needs a unique `id`.** The app skips any id it has already applied (the same list used for links), so nothing is added twice.
- Setup: the phone saves the gist id from a one-time link `https://dmorgan12.github.io/fuel-log/#sync=<gist id>`, after a confirm. You can also see the status or turn sync off in **Settings → Assistant sync**. The gist id is not in this repo.
- Reading: the app fetches `https://gist.githubusercontent.com/dmorgan12/<id>/raw/fuel-inbox.json` (CORS `*`, no token), and falls back to `https://api.github.com/gists/<id>` (unauthenticated, 60 requests/hour per IP). The phone never writes.
- Synced entries get a small **auto** badge, and a toast says "Added from assistant".

### Bot script

`tools/fuel-add.sh` (Node) appends a payload to the inbox using the `gh` login on the box, and removes payloads older than 30 days.

```
tools/fuel-add.sh --date 2026-12-08 --meal lunch --items '[{"name":"Grilled Nuggets, 12 ct","brand":"Chick-fil-A","servings":1,"kcal":200,"protein":38,"carbs":2,"fat":4.5}]'
tools/fuel-add.sh --json '{"date":"yesterday","meal":"dinner","items":[{"name":"Steak","kcal":600,"protein":60}]}'
echo '{"date":"today","meal":"snacks","items":[{"name":"Cookie","kcal":92}]}' | tools/fuel-add.sh
tools/fuel-add.sh --list        # show what's in the inbox
tools/fuel-add.sh --dry-run ... # validate and print, don't write
```
Training and exercise fields (all optional; can be sent alone or with food):

```
tools/fuel-add.sh --date 2026-12-08 --exercise '{"name":"Chopping wood","minutes":40,"kcal":405}'
tools/fuel-add.sh --date 2026-12-08 --workout '{"title":"EH Session #4","details":"Tempo run ...","session":"4","minutes":35,"kcal":380,"zones":[5,20,8,2,0],"restingHr":52,"vo2max":44}'
tools/fuel-add.sh --date 2026-12-08 --run '{"miles":3.1,"minutes":29,"kcal":330,"zones":[2,18,9,0,0]}'
tools/fuel-add.sh --date 2026-12-07 --lift '{"name":"Barbell front squat","weight":135,"reps":8,"sets":3}'
tools/fuel-add.sh --date 2026-12-08 --weight 200.4
tools/fuel-add.sh --date 2026-12-08 --shift on
```
- `exercise` goes into the day's Exercise section on Today (`name` or `type`, `minutes`, `kcal`).
- `workout` shows on the Workouts page and as a tiny "workout →" link on Today. Fields: `title`, `details`, `session` (EH session number), `minutes`, `kcal`, `zones` (5 zone minutes, array or `{1:..}`), `restingHr`, `vo2max`, `done`. A workout with the same date and title is updated, not duplicated.
- `run`: `miles`, `minutes`, `kcal`, `zones`, `title`. `lift`: `name`, `weight` (lb), `reps`, `sets`, `perSide`, `load`. `weight`: body weight in lb. `shift`: `on`/`off`.
- The same objects can be put in the JSON itself (`--json '{"date":"...","workout":{...}}'`), in quick-add links, or in arrays (`workouts`, `lifts`, `runs`).

Options: `--id <unique id>` (default random), `--gist <id>`. The gist id comes from `$FUEL_INBOX_GIST`, or from `gist_id=` in `/home/box/agent-data/fuel-log-sync.txt` (box only).

## Bulk history import (one-time, e.g. a MyFitnessPal backfill)

The same private gist can hold a second file, `fuel-history.json`. On sync (open, resume, Sync button) the app fetches it and applies it **once per `id`**; the id is stored with the applied link ids, so re-syncs never double it.

```json
{ "kind": "fuel-history", "id": "mfp-history-2026-12-08",
  "days": { "2026-09-02": { "entries": [ { "meal": "breakfast", "name": "Honey", "serving": "1 Tbsp", "kcal": 70, "protein": 0, "carbs": 17, "fat": 0 } ],
                            "exercise": [ { "type": "Walk", "minutes": 30, "kcal": 150 } ] } },
  "weights": [ { "date": "2026-08-17", "lb": 200.0 } ],
  "workouts": [ { "date": "2026-10-09", "title": "...", "details": "...", "minutes": 30, "kcal": 0, "session": "1", "zones": [0,0,0,0,0], "uncertain": false, "movements": [ { "name": "KB swing", "weight": 40, "reps": 12 } ] } ],
  "lifts": [ { "date": "2026-12-07", "name": "Barbell front squat", "weight": 135, "reps": 8, "sets": 4 } ],
  "replace": { "foodDates": ["2026-12-08"], "exerciseDates": ["2026-12-08"] } }
```
On `replace` dates the day's existing food (or exercise) is cleared before the import's entries are added, so earlier assistant entries for those dates don't double up. That clearing also removes assistant entries for those dates that were sent **after** the snapshot. So a history file can carry `createdAt` (the snapshot time, ISO UTC): right after the import, the app re-applies, in `createdAt` order, the inbox payloads created after that time that add food/exercise to (or delete/update food/exercise on) the replaced dates. Items already on the day from the same payload are not added twice. Without `createdAt` there is no replay. (Added in SW v12, after the Dec 8 evening entries were wiped by the `mfp-history-2026-12-08` replace.) The gist inbox's 30-day pruning is by `createdAt` (when the payload was added), not by diary date, so old diary dates are not dropped. Because the repo is public, history files never go in the repo.

### Corrections (additive `replace` keys)

A later history file with a **new `id`** is applied again (once), so it doubles as a correction channel. Besides `foodDates` / `exerciseDates`, `replace` accepts, all optional:

```json
"replace": { "foodDates": [], "exerciseDates": [], "workoutDates": ["2026-12-07"], "runDates": [], "liftDates": ["2026-12-07"], "weightDates": ["2026-12-08"] }
```

On those dates the app first **removes** the existing records of that kind (workouts / standalone runs / lifts / weigh-ins), then adds what the file contains. A date listed with nothing re-added is a pure delete. Workouts that are re-sent without `workoutDates` update in place by date + title (keeping the Done tick). Notes:
- Only one `fuel-history.json` exists in the gist, so a new file overwrites the old one. A device that has not yet applied the earlier id would miss it; until the first import is confirmed on the phone, make correction files complete supersets.
- Replacing a date also removes anything Dylan typed on that date in the app, so list only dates you mean to overwrite.
- Existing inbox fields are unchanged and fully backward compatible; `delete` / `update` (below) are new, optional keys. Without them, inbox payloads still only add (workouts with the same date + title update in place); lifts and runs always append.

### Inbox corrections: `delete` and `update`

Any inbox payload may carry `delete` and/or `update` (each an object or an array). They are applied **first**, before the payload's own food / exercise / workout / run / lift / weight additions, so *delete + add* in one payload is a replace. A payload with only `delete`/`update` is valid. Like every payload it applies **once per `id`**.

Phone-side record ids are random, so records are picked with a flat **selector** instead of an id (an `id` is also accepted and wins when given). A selector needs a `type` and either an `id` or a `date` (the payload's own `date` is the default). Everything else is optional and only narrows the match:

| selector field | meaning |
|---|---|
| `type` | `workout`, `run`, `lift`, `exercise` (a Today exercise row), `food` (a diary item), `weight` |
| `date` | `YYYY-MM-DD` / `today` / `yesterday` (required unless `id` is given) |
| `title` or `name` | case-insensitive "contains" on the workout title / lift name / exercise type / food name |
| `miles`, `minutes`, `kcal`, `reps`, `sets`, `runMinutes`, `protein`, `carbs`, `fat`, `weight` (or `lb` for a weigh-in), `meal` | must equal (within 0.05) |

```json
{ "id": "fix-20261210-run-minutes", "date": "2026-12-09",
  "delete": [ { "type": "run", "miles": 2.68, "minutes": 30 } ],
  "update": [ { "type": "workout", "match": { "title": "Norwegian" }, "set": { "miles": 2.68, "runMinutes": 30 } } ] }
```

- `delete` removes every matching record. `update` changes only the fields listed in `set` (nothing else is touched; `set.date` moves a workout/run/lift to another day). Settable fields: workout `title details session kind kcalEstimate minutes kcal miles runMinutes restingHr vo2max zones movements done uncertain`; run `title miles minutes kcal zones`; lift `name weight reps sets load note perSide`; exercise `type minutes kcal`; food `name brand serving kcal protein carbs fat servings meal`; weight `lb`.
- Safety: a selector that matches nothing, or more than 25 records, is skipped (nothing is changed for that selector); an unscoped selector (no `id` and no `date`) is rejected. Re-sending the same payload `id` does nothing.
- Order inside the inbox is by `createdAt`, so a correction sent after the entry it fixes always lands after it, including on a fresh device replaying the whole inbox.
- CLI: `node tools/fuel-add.mjs --id fix-… --date 2026-12-09 --delete '{"type":"run","miles":2.68,"minutes":30}' --update '{"type":"workout","match":{"title":"Norwegian"},"set":{"miles":2.68}}'` (use `--dry-run` first).
- A phone still running a service-worker version older than v11 would mark the payload applied while ignoring `delete`/`update`. Send corrections only after the app version that understands them is live (it updates itself on the next open).

### Lift name aliases

Lift names are normalized on the way in and when the app loads (`LIFT_ALIASES` in `js/features.js`): `Barbell deadlift` → `Barbell conventional deadlift`, so both spellings share one progression chart. Add a line to that map to alias another name.

## Backup format

**More → Backup** downloads `{ "app": "fuel-log", "exportedAt": "...", "state": { settings, days, foods, recipes, weights, ... } }`. `days` is keyed by `YYYY-MM-DD`, and each day holds `{ entries[], water, note, exercise[] }`. Restore can merge into the current data or replace it.

## Development

```
npm test              # unit tests: macro math, dates, recipes, links, zxing decode of barcode images, sync (node:test)
npm run scanner-smoke # headless camera scan with a fake camera (zxing + native), permission denial, cancel
npm run sync-smoke    # end-to-end against the real inbox gist (backs it up and restores it)
npm install       # installs playwright-core for the smoke test only
npm run smoke     # headless Chrome end-to-end test (CHROME_PATH=/path/to/chrome); SKIP_NET=1 skips live API searches
npm run serve     # http://localhost:8765/
```

Data sources: [Open Food Facts](https://world.openfoodfacts.org) (ODbL) and [USDA FoodData Central](https://fdc.nal.usda.gov). The USDA key in `js/api.js` is the public `DEMO_KEY`, which has low rate limits. A personal key can be entered in Settings and stays on the device.

When you change any app file, bump `VERSION` in `sw.js` so installed copies pick up the update.
