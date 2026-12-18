const express = require('express');
const db = require('../db');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Daily nutrition totals between from and to (inclusive); days without meals
// are returned as zeros so charts have no gaps.
router.get('/', (req, res) => {
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return res.status(400).json({ error: 'from und to (YYYY-MM-DD) erforderlich' });
  }

  const rows = db.all(
    `SELECT entry_date AS date, SUM(calories) AS calories, SUM(salt_g) AS saltG,
            SUM(protein_g) AS proteinG, SUM(carbs_g) AS carbsG, SUM(fat_g) AS fatG
     FROM meals WHERE user_id = ? AND entry_date BETWEEN ? AND ? GROUP BY entry_date`,
    [req.userId, from, to]
  );
  const byDate = new Map(rows.map((r) => [r.date, r]));

  const days = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end && days.length < 3660) {
    const date = cursor.toISOString().slice(0, 10);
    days.push(byDate.get(date) ?? { date, calories: 0, saltG: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  res.json(days);
});

module.exports = router;
