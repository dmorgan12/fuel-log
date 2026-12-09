// Seed foods and recipes. Nutrition data only (published label / restaurant / USDA values).
// Values are PER ONE base serving. altServings multiply the base serving.

export const SEED_VERSION = 2;

export const SEED_FOODS = [
  { id: 'seed-egg-large', name: 'Egg, large', brand: 'Whole, cooked', serving: '1 large egg (50 g)', kcal: 72, protein: 6.3, carbs: 0.4, fat: 4.8, note: 'USDA' },
  { id: 'seed-bacon-slice', name: 'Bacon, pork, cooked', brand: '', serving: '1 slice (8 g)', kcal: 43, protein: 3, carbs: 0.1, fat: 3.3, note: 'USDA' },
  { id: 'seed-coffee-black', name: 'Coffee, black', brand: 'Brewed', serving: '1 cup (8 fl oz)', kcal: 2, protein: 0.3, carbs: 0, fat: 0, altServings: [{ label: '12 fl oz', mult: 1.5 }, { label: '16 fl oz', mult: 2 }, { label: '20 fl oz', mult: 2.5 }], note: 'USDA' },
  { id: 'seed-cane-sugar', name: 'Cane sugar', brand: 'Granulated', serving: '1 tsp (4 g)', kcal: 16, protein: 0, carbs: 4.2, fat: 0, altServings: [{ label: '1 Tbsp (12 g)', mult: 3 }], note: 'USDA. 1.75 Tbsp = 5.25 tsp' },
  { id: 'seed-banana-medium', name: 'Banana, medium', brand: '7" to 7 7/8"', serving: '1 medium (118 g)', kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, note: 'USDA' },
  { id: 'seed-chobani-mango', name: 'Chobani Greek Yogurt, Mango', brand: 'Chobani', serving: '1 container', kcal: 140, protein: 20, carbs: 8, fat: 3 },
  { id: 'seed-ready-dcss', name: 'Ready Protein Bar, Dark Chocolate Sea Salt', brand: 'Ready', serving: '1 bar (56 g)', kcal: 200, protein: 15, carbs: 28, fat: 5, note: 'Label: 7 g fiber, 10 g sugar' },
  { id: 'seed-cfa-grilled-nuggets-12', name: 'Grilled Nuggets, 12 ct', brand: 'Chick-fil-A', serving: '12 ct (142 g)', kcal: 200, protein: 38, carbs: 2, fat: 4.5, altServings: [{ label: '8 ct (95 g)', mult: 0.65 }], note: 'Chick-fil-A nutrition guide' },
  { id: 'seed-cfa-grilled-filet', name: 'Grilled Chicken Sandwich, lettuce wrap (filet only)', brand: 'Chick-fil-A', serving: '1 grilled filet (84 g)', kcal: 110, protein: 21, carbs: 1, fat: 2, note: 'Chick-fil-A "Grilled Filet" entry; no bun. Add toppings separately.' },
  { id: 'seed-cfa-honey-mustard', name: 'Honey Mustard Sauce', brand: 'Chick-fil-A', serving: '1 packet (28 g)', kcal: 50, protein: 0, carbs: 11, fat: 0, note: 'Chick-fil-A nutrition guide' },
];

export const SEED_RECIPES = [
  {
    id: 'lizzies-bread',
    name: "Alanna's Lizzie's Bread",
    servings: 24,
    servingLabel: '1 slice (1/12 loaf)',
    altServings: [{ label: '1 loaf (12 slices)', mult: 12 }],
    note: 'Makes 2 loaves, 12 slices per loaf. About 2,710 kcal per batch.',
    ingredients: [
      { name: 'All-purpose flour', serving: '1 cup (125 g)', servings: 4.75, kcal: 455, protein: 12.9, carbs: 95.4, fat: 1.22 },
      { name: 'Honey', serving: '1/4 cup', servings: 1, kcal: 256, protein: 0.2, carbs: 69.2, fat: 0 },
      { name: 'Avocado oil', serving: '1 Tbsp', servings: 2, kcal: 124, protein: 0, carbs: 0, fat: 14 },
      { name: 'Milk', serving: '2 Tbsp', servings: 1, kcal: 18, protein: 1, carbs: 1.5, fat: 1 },
      { name: 'Active dry yeast', serving: '1 Tbsp', servings: 1, kcal: 23, protein: 3, carbs: 3, fat: 0.4 },
      { name: 'Salt', serving: '1 tsp', servings: 2, kcal: 0, protein: 0, carbs: 0, fat: 0 },
      { name: 'Water', serving: '1 cup', servings: 2, kcal: 0, protein: 0, carbs: 0, fat: 0 },
    ],
  },
  {
    id: 'raisin-cookie',
    name: "Alanna's raisin cookie (macros estimate)",
    servings: 1,
    servingLabel: '1 cookie',
    estimate: true,
    note: 'Per cookie: 92 kcal, 13 g carbs, 4 g fat, 1 g protein (macros estimate).',
    ingredients: [
      { name: 'Raisin cookie, per cookie (estimate)', serving: '1 cookie', servings: 1, kcal: 92, protein: 1, carbs: 13, fat: 4 },
    ],
  },
];

const item = (name, brand, serving, kcal, protein, carbs, fat) => ({ name, brand, serving, servings: 1, kcal, protein, carbs, fat });

export const SEED_SAVED_MEALS = [
  { id: 'sm-usual-breakfast', name: 'Usual breakfast', meal: 'breakfast', items: [
    item('Eggs, large', 'Whole, cooked', '4 large eggs', 286, 24, 2, 19),
    item('Coffee with 1¾ Tbsp cane sugar', '', '1 coffee + 1¾ Tbsp sugar', 86, 0, 21, 0),
  ] },
  { id: 'sm-cfa-usual', name: 'CFA usual', meal: 'lunch', items: [
    item('Grilled Nuggets, 12 ct', 'Chick-fil-A', '12 ct (142 g)', 200, 38, 2, 4.5),
    item('Grilled Chicken Sandwich, lettuce wrap (filet only)', 'Chick-fil-A', '1 grilled filet (84 g)', 110, 21, 1, 2),
    item('Honey Mustard Sauce', 'Chick-fil-A', '1 packet (28 g)', 50, 0, 11, 0),
  ] },
  { id: 'sm-yogurt-bowl', name: 'Yogurt bowl', meal: 'breakfast', items: [
    item('Plain nonfat Greek yogurt', '', '4/5 cup', 105, 18, 7, 0.5),
    item('Honey', '', '2 Tbsp', 128, 0, 34, 0),
    item('Granola', '', '1/4 cup', 130, 3, 20, 5),
  ] },
];

// Favorites: references to saved foods / recipes, grouped (Home recipes, Chick-fil-A).
export const SEED_FAVORITES = [
  { id: 'fav-lizzies-bread', foodId: 'recipe-lizzies-bread', group: 'Home recipes' },
  { id: 'fav-raisin-cookie', foodId: 'recipe-raisin-cookie', group: 'Home recipes' },
  { id: 'fav-cfa-nuggets', foodId: 'seed-cfa-grilled-nuggets-12', group: 'Chick-fil-A' },
  { id: 'fav-cfa-filet', foodId: 'seed-cfa-grilled-filet', group: 'Chick-fil-A' },
  { id: 'fav-cfa-honey-mustard', foodId: 'seed-cfa-honey-mustard', group: 'Chick-fil-A' },
];

// Lifts from Everyday Heroes Session #1 (Dec 7, 2026). Per-side reps are noted in `load`.
export const SEED_LIFTS = [
  { id: 'lift-seed-front-squat', date: '2026-12-07', name: 'Barbell front squat', weight: 135, reps: 8, sets: 1, perSide: false, load: '' },
  { id: 'lift-seed-cable-pulldown', date: '2026-12-07', name: 'Crossbody cable lat pulldown', weight: 42.5, reps: 8, sets: 1, perSide: true, load: '8 per side' },
  { id: 'lift-seed-split-squat', date: '2026-12-07', name: 'Goblet Bulgarian split squat', weight: 70, reps: 8, sets: 1, perSide: true, load: '45 lb KB + 25 lb DB, 8 per side' },
  { id: 'lift-seed-reverse-lunge', date: '2026-12-07', name: 'Front-foot-elevated reverse lunge', weight: 70, reps: 8, sets: 1, perSide: true, load: '45 lb KB + 25 lb DB, 8 per side' },
];
