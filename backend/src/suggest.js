// Meal suggestion from the user's own ingredients. The LLM composes a small,
// coherent dish; the amounts are then checked and scaled here (a LLM is bad at
// arithmetic) so the dish roughly hits what is still missing today.
const { nameKey } = require('./util');

const FIELDS = ['calories', 'fatG', 'carbsG', 'proteinG', 'saltG'];
const MEAL_SHARE = 0.4; // one meal covers at most this share of a day's ideal
const LIMIT_SHARE = 0.8;
const BOOST_SHARE = 0.6;
const SCALE_TOLERANCE = 0.25;
const MIN_PRECISE = 6;
const MAX_LIST = 120;

const round1 = (v) => Math.round(v * 10) / 10;
const zeros = () => Object.fromEntries(FIELDS.map((f) => [f, 0]));

const perG = (ing) => ({
  calories: ing.calories_per_100g / 100,
  proteinG: ing.protein_per_100g / 100,
  carbsG: ing.carbs_per_100g / 100,
  fatG: ing.fat_per_100g / 100,
  saltG: ing.salt_per_100g / 100,
});

// What one meal should roughly contain, and which nutrients are already at/over the ideal.
function mealGoal(consumed, targets) {
  const goal = {};
  const over = [];
  const limit = []; // already (nearly) enough: the dish should contain little of it
  const boost = []; // clearly too little so far: the dish should contain more of it
  for (const f of FIELDS) {
    const rest = Math.max(targets.ideal[f] - consumed[f], 0);
    goal[f] = Math.round(Math.min(rest, MEAL_SHARE * targets.ideal[f]) * 10) / 10;
    if (consumed[f] >= targets.ideal[f]) over.push(f);
    const share = consumed[f] / targets.ideal[f];
    if (share >= LIMIT_SHARE) limit.push(f);
    else if (share < BOOST_SHARE && f !== 'saltG' && f !== 'calories') boost.push(f);
  }
  return { goal, over, limit, boost };
}

// Mostly precise ingredients (scanned/manual): estimated ones are only added when too few precise exist.
function usableIngredients(all) {
  const precise = all.filter((i) => i.accuracy !== 'estimated');
  return precise.length >= MIN_PRECISE ? precise : all;
}

// Compact ingredient list for the prompt (names must be reused exactly).
function ingredientList(ingredients) {
  return ingredients.slice(0, MAX_LIST).map((i) =>
    `- ${i.name}${i.accuracy === 'estimated' ? ' [geschätzt]' : ''}: ${Math.round(i.calories_per_100g)} kcal, Fett ${round1(i.fat_per_100g)}, KH ${round1(i.carbs_per_100g)}, Eiweiß ${round1(i.protein_per_100g)}, Salz ${round1(i.salt_per_100g)} (je 100 g)`
  ).join('\n');
}

// Maps the model's items to stored ingredients (exact name, else unique prefix/containment),
// drops unknown or duplicate names and scales the amounts towards the calorie goal.
function resolveDish(dish, ingredients, goal) {
  const byKey = new Map(ingredients.map((i) => [nameKey(i.name), i]));
  const find = (name) => {
    const k = nameKey(name);
    if (byKey.has(k)) return byKey.get(k);
    const near = ingredients.filter((i) => nameKey(i.name).startsWith(k) || k.startsWith(nameKey(i.name)));
    return near.length === 1 ? near[0] : null;
  };
  const used = new Set();
  let chosen = [];
  for (const it of dish.items) {
    const ing = find(it.name);
    const g = Number(it.quantityG);
    if (!ing || used.has(ing.id) || !(g > 0)) continue;
    used.add(ing.id);
    chosen.push({ ing, g: Math.min(g, 600) });
  }
  const kcal = () => chosen.reduce((a, c) => a + perG(c.ing).calories * c.g, 0);
  if (chosen.length && goal.calories > 0 && kcal() > 0) {
    const ratio = goal.calories / kcal();
    if (ratio < 1 - SCALE_TOLERANCE || ratio > 1 + SCALE_TOLERANCE) {
      const f = Math.min(Math.max(ratio, 0.4), 1.6);
      chosen = chosen.map((c) => ({ ...c, g: Math.max(Math.round((c.g * f) / 10) * 10, 10) }));
    }
  }
  chosen = chosen.map((c) => ({ ...c, g: Math.max(Math.round(c.g / 5) * 5, 5) }));
  const total = zeros();
  const items = chosen.map(({ ing, g }) => {
    const per = perG(ing);
    const row = { ingredientId: ing.id, name: ing.name, quantityG: g };
    for (const f of FIELDS) { row[f] = round1(per[f] * g); total[f] += per[f] * g; }
    return row;
  });
  return { name: String(dish.name || '').trim(), prep: String(dish.prep || '').trim().slice(0, 200), items, total: Object.fromEntries(FIELDS.map((f) => [f, round1(total[f])])) };
}

function buildResult(dish, consumed, targets, over, goal) {
  const after = {};
  for (const f of FIELDS) after[f] = round1(consumed[f] + dish.total[f]);
  return {
    name: dish.name,
    prep: dish.prep ?? '',
    items: dish.items,
    total: dish.total,
    consumed: Object.fromEntries(FIELDS.map((f) => [f, round1(consumed[f])])),
    after,
    ideal: targets.ideal,
    goal,
    over,
  };
}

module.exports = { usableIngredients, mealGoal, ingredientList, resolveDish, buildResult, FIELDS };
