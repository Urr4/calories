const { default: fetch } = require('node-fetch');

const USDA_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
// DEMO_KEY works but is heavily rate limited; set USDA_API_KEY for real use.
const API_KEY = () => process.env.USDA_API_KEY || 'DEMO_KEY';

// FoodData Central nutrient numbers.
const N = { kcal: '208', protein: '203', fat: '204', carbs: '205', sodiumMg: '307', fiber: '291' };

function nutrient(food, number, unit) {
  const n = (food.foodNutrients || []).find(
    (x) => String(x.nutrientNumber) === number && (!unit || String(x.unitName).toUpperCase() === unit)
  );
  return n ? Number(n.value) : null;
}

// Maps a FoodData Central search hit to our per-100g values. Returns null if
// the entry has no energy value. Salt = sodium * 2.5 (sodium is in mg).
function mapFood(food) {
  const kcal = nutrient(food, N.kcal, 'KCAL');
  if (kcal == null) return null;
  const sodiumMg = nutrient(food, N.sodiumMg) ?? 0;
  return {
    source: 'usda',
    sourceId: String(food.fdcId),
    name: food.description,
    caloriesPer100g: kcal,
    proteinPer100g: nutrient(food, N.protein) ?? 0,
    fatPer100g: nutrient(food, N.fat) ?? 0,
    carbsPer100g: nutrient(food, N.carbs) ?? 0,
    saltPer100g: Math.round(sodiumMg * 2.5) / 1000,
    fiberPer100g: nutrient(food, N.fiber),
  };
}

// Searches generic (non-branded) foods, e.g. "egg whole raw".
async function searchFoods(query, limit = 8) {
  const url = new URL(USDA_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('dataType', 'Foundation,SR Legacy');
  url.searchParams.set('pageSize', String(limit));
  url.searchParams.set('api_key', API_KEY());
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`USDA antwortete mit HTTP ${res.status}`);
  const data = await res.json();
  return (data.foods || []).map(mapFood).filter(Boolean);
}

module.exports = { searchFoods, mapFood };
