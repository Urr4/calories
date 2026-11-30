const express = require('express');
const db = require('../db');

const router = express.Router();

const DEFAULTS = { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 };
const KEYS = { calories: 'calories', saltG: 'salt_g', proteinG: 'protein_g', fatG: 'fat_g', carbsG: 'carbs_g' };

function readTargets() {
  const stored = new Map(db.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  return Object.fromEntries(
    Object.entries(KEYS).map(([field, key]) => [field, stored.get(`target_${key}`) ?? DEFAULTS[field]])
  );
}

router.get('/', (req, res) => res.json(readTargets()));

router.put('/', (req, res) => {
  for (const field of Object.keys(KEYS)) {
    const v = Number(req.body[field]);
    if (!(v > 0)) return res.status(400).json({ error: `${field} muss > 0 sein` });
  }
  for (const [field, key] of Object.entries(KEYS)) {
    db.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [`target_${key}`, Number(req.body[field])]
    );
  }
  res.json(readTargets());
});

module.exports = router;
