// Meal suggestion from the user's own ingredients: a small deterministic
// search (a LLM is bad at arithmetic) that fills the gap between what was eaten
// today and the ideal targets.

const FIELDS = ['calories', 'proteinG', 'carbsG', 'fatG', 'saltG'];
const MEAL_SHARE = 0.4; // one meal covers at most this share of a day's ideal
const STEP_G = 10;
const MIN_G = 10;
const MAX_G = 400;
const MAX_ITEMS = 5;
const MAX_TOTAL_G = 800;
const WEIGHT = { calories: 1, proteinG: 1.5, carbsG: 1, fatG: 1, saltG: 3 };
const OVER_WEIGHT = 6;

const perG = (ing) => ({
  calories: ing.calories_per_100g / 100,
  proteinG: ing.protein_per_100g / 100,
  carbsG: ing.carbs_per_100g / 100,
  fatG: ing.fat_per_100g / 100,
  saltG: ing.salt_per_100g / 100,
});

function context(consumed, targets) {
  const goal = {};
  const over = [];
  for (const f of FIELDS) {
    const rest = Math.max(targets.ideal[f] - consumed[f], 0);
    goal[f] = { target: Math.min(rest, MEAL_SHARE * targets.ideal[f]), over: consumed[f] >= targets.ideal[f] };
    if (goal[f].over) over.push(f);
  }
  return { goal, over };
}

// 0 = the meal hits the gap exactly. Nutrients already at/over the ideal value
// are penalized for every gram they get; salt is a limit (less is fine).
function score(sum, ctx, targets) {
  let total = 0;
  for (const f of FIELDS) {
    const { target, over } = ctx.goal[f];
    const ideal = targets.ideal[f];
    const a = sum[f];
    if (over) total += OVER_WEIGHT * (a / ideal) ** 2;
    else if (f === 'saltG') total += WEIGHT[f] * (Math.max(a - target, 0) / ideal) ** 2 + 0.2 * (a / ideal) ** 2;
    else total += WEIGHT[f] * ((a - target) / ideal) ** 2;
  }
  return total;
}

function suggestMeal({ ingredients, consumed, targets, exclude = [] }) {
  const ctx = context(consumed, targets);
  const skip = new Set(exclude);
  const candidates = ingredients
    .filter((i) => !skip.has(i.id))
    .map((i) => ({ ing: i, per: perG(i) }))
    .filter((c) => FIELDS.some((f) => c.per[f] > 0));

  const chosen = []; // { c, g }
  const sumOf = (list) => {
    const s = Object.fromEntries(FIELDS.map((f) => [f, 0]));
    for (const { c, g } of list) for (const f of FIELDS) s[f] += c.per[f] * g;
    return s;
  };
  const weightOf = (list) => list.reduce((a, x) => a + x.g, 0);
  let best = score(sumOf(chosen), ctx, targets);

  for (let round = 0; round < MAX_ITEMS; round += 1) {
    let pick = null;
    for (const c of candidates) {
      if (chosen.some((x) => x.c === c)) continue;
      for (let g = MIN_G; g <= MAX_G; g += STEP_G) {
        const next = [...chosen, { c, g }];
        if (weightOf(next) > MAX_TOTAL_G) break;
        const s = score(sumOf(next), ctx, targets);
        if (s < best - 0.002 && (!pick || s < pick.s)) pick = { c, g, s };
      }
    }
    if (!pick) break;
    chosen.push({ c: pick.c, g: pick.g });
    best = pick.s;
    // Re-tune all amounts with the new item in the mix.
    for (let pass = 0; pass < 2; pass += 1) {
      for (const item of chosen) {
        for (let g = MIN_G; g <= MAX_G; g += STEP_G) {
          if (g === item.g) continue;
          const prev = item.g;
          item.g = g;
          const s = weightOf(chosen) <= MAX_TOTAL_G ? score(sumOf(chosen), ctx, targets) : Infinity;
          if (s < best - 1e-9) best = s; else item.g = prev;
        }
      }
    }
  }

  const round1 = (v) => Math.round(v * 10) / 10;
  const total = sumOf(chosen);
  const items = chosen.map(({ c, g }) => ({
    ingredientId: c.ing.id,
    name: c.ing.name,
    quantityG: g,
    ...Object.fromEntries(FIELDS.map((f) => [f, round1(c.per[f] * g)])),
  }));
  return {
    items,
    total: Object.fromEntries(FIELDS.map((f) => [f, round1(total[f])])),
    consumed: Object.fromEntries(FIELDS.map((f) => [f, round1(consumed[f])])),
    after: Object.fromEntries(FIELDS.map((f) => [f, round1(consumed[f] + total[f])])),
    ideal: targets.ideal,
    over: ctx.over,
  };
}

module.exports = { suggestMeal, FIELDS };
