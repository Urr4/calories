const express = require('express');
const db = require('../db');
const ollama = require('../ollama');
const { usableIngredients, mealGoal, ingredientList, resolveDish, buildResult, FIELDS } = require('../suggest');
const { readTargets } = require('./targets');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Meal suggestion: the LLM composes a quick, simple dish from the already
// scanned ingredients (type 'Zutat', mostly 'Präzise') for what is still missing today. `avoid`
// holds names of earlier suggestions ("another suggestion").
router.post('/meal', async (req, res) => {
  const date = String(req.body?.date ?? '');
  if (!DATE_RE.test(date)) return res.status(400).json({ error: 'date (YYYY-MM-DD) erforderlich' });
  const avoid = (Array.isArray(req.body?.avoid) ? req.body.avoid : []).map((a) => String(a).slice(0, 100)).slice(0, 10);
  const ingredients = usableIngredients(db.all("SELECT * FROM ingredients WHERE kind = 'ingredient' ORDER BY name"));
  if (!ingredients.length) return res.status(409).json({ error: 'Es sind noch keine Zutaten gespeichert.' });
  const consumed = db.get(
    `SELECT COALESCE(SUM(calories), 0) AS calories, COALESCE(SUM(protein_g), 0) AS proteinG,
            COALESCE(SUM(carbs_g), 0) AS carbsG, COALESCE(SUM(fat_g), 0) AS fatG, COALESCE(SUM(salt_g), 0) AS saltG
     FROM meals WHERE user_id = ? AND entry_date = ?`,
    [req.userId, date]
  );
  const targets = readTargets(req.userId);
  const { goal, over, limit, boost } = mealGoal(consumed, targets);
  if (goal.calories < 50) return res.json(buildResult({ name: '', items: [], total: Object.fromEntries(FIELDS.map((f) => [f, 0])) }, consumed, targets, over, goal));
  try {
    let dish = null;
    for (let attempt = 0; attempt < 2 && !dish?.items.length; attempt += 1) {
      const raw = await ollama.suggestDish({ list: ingredientList(ingredients), goal, limit, boost, avoid });
      dish = resolveDish(raw, ingredients, goal);
    }
    if (!dish.items.length) return res.status(502).json({ error: 'Das Sprachmodell fand kein passendes Gericht aus deinen Zutaten. Bitte nochmal versuchen.' });
    res.json(buildResult(dish, consumed, targets, over, goal));
  } catch (err) {
    console.error(`Meal suggestion failed: ${err.message}`);
    res.status(502).json({ error: err.message || 'Vorschlag fehlgeschlagen' });
  }
});

module.exports = router;
