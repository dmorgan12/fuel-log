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
Options: `--id <unique id>` (default random), `--gist <id>`. The gist id comes from `$FUEL_INBOX_GIST`, or from `gist_id=` in `/home/box/agent-data/fuel-log-sync.txt` (box only).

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
