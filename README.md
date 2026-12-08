# Fuel Log

A small, private food and fitness log that installs to a phone's home screen. Static HTML/CSS/vanilla JS on GitHub Pages: no build step, no backend, no account, no analytics.

**Live app:** https://dmorgan12.github.io/fuel-log/

All personal data (diary, weigh-ins, notes, settings) is stored in the browser's `localStorage` on the device. Nothing personal is in this repo. Seed foods and recipes in `js/seed.js` are plain nutrition data.

## Features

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

**iPhone note**: iOS keeps a home-screen web app's storage separate from Safari. A link tapped in a chat opens in Safari. If the user logs in the home-screen app, they tap **Copy for app** on the confirm screen, then **Paste assistant link** in the app. The same JSON can also be pasted with **Import day**.

## Backup format

**More → Backup** downloads `{ "app": "fuel-log", "exportedAt": "...", "state": { settings, days, foods, recipes, weights, ... } }`. `days` is keyed by `YYYY-MM-DD`, and each day holds `{ entries[], water, note, exercise[] }`. Restore can merge into the current data or replace it.

## Development

```
npm test          # unit tests for macro math, dates, recipes, link encode/decode (node:test)
npm install       # installs playwright-core for the smoke test only
npm run smoke     # headless Chrome end-to-end test (CHROME_PATH=/path/to/chrome); SKIP_NET=1 skips live API searches
npm run serve     # http://localhost:8765/
```

Data sources: [Open Food Facts](https://world.openfoodfacts.org) (ODbL) and [USDA FoodData Central](https://fdc.nal.usda.gov). The USDA key in `js/api.js` is the public `DEMO_KEY`, which has low rate limits. A personal key can be entered in Settings and stays on the device.

When you change any app file, bump `VERSION` in `sw.js` so installed copies pick up the update.
