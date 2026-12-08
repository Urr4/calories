const express = require('express');
const db = require('../db');
const { suggestMeal } = require('../suggest');
const { readTargets } = require('./targets');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Meal suggestion from already scanned ingredients (not dishes) that moves
// today's intake towards the ideal values; `exclude` holds ingredient ids of
// earlier suggestions for "another suggestion".
router.post('/meal', (req, res) => {
  const date = String(req.body?.date ?? '');
  if (!DATE_RE.test(date)) return res.status(400).json({ error: 'date (YYYY-MM-DD) erforderlich' });
  const exclude = Array.isArray(req.body?.exclude) ? req.body.exclude.map(String) : [];
  const ingredients = db.all("SELECT * FROM ingredients WHERE kind = 'ingredient'");
  if (!ingredients.length) return res.status(409).json({ error: 'Es sind noch keine Zutaten gespeichert.' });
  const row = db.get(
    `SELECT COALESCE(SUM(calories), 0) AS calories, COALESCE(SUM(protein_g), 0) AS proteinG,
            COALESCE(SUM(carbs_g), 0) AS carbsG, COALESCE(SUM(fat_g), 0) AS fatG, COALESCE(SUM(salt_g), 0) AS saltG
     FROM meals WHERE entry_date = ?`,
    [date]
  );
  res.json(suggestMeal({ ingredients, consumed: row, targets: readTargets(), exclude }));
});

module.exports = router;
