const express = require('express');
const db = require('../db');

const router = express.Router();

const IDEAL_DEFAULTS = { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 };
const KEYS = { calories: 'calories', saltG: 'salt_g', proteinG: 'protein_g', fatG: 'fat_g', carbsG: 'carbs_g' };
const LEVELS = ['min', 'ideal', 'max'];
const round = (v) => Math.round(v * 10) / 10;

// The ideal value keeps its original key (target_<key>), so existing installations
// keep their targets; min/max are stored as target_min_<key> / target_max_<key>.
const storeKey = (level, key) => (level === 'ideal' ? `target_${key}` : `target_${level}_${key}`);

// Not yet maintained min/max values default to 80 % / 120 % of the ideal value.
function defaultFor(level, ideal) {
  return level === 'min' ? round(ideal * 0.8) : level === 'max' ? round(ideal * 1.2) : ideal;
}

function readTargets() {
  const stored = new Map(db.all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  const result = { min: {}, ideal: {}, max: {} };
  for (const [field, key] of Object.entries(KEYS)) {
    const ideal = stored.get(storeKey('ideal', key)) ?? IDEAL_DEFAULTS[field];
    for (const level of LEVELS) {
      result[level][field] = stored.get(storeKey(level, key)) ?? defaultFor(level, ideal);
    }
  }
  return result;
}

router.get('/', (req, res) => res.json(readTargets()));

router.put('/', (req, res) => {
  const body = req.body ?? {};
  for (const field of Object.keys(KEYS)) {
    const [min, ideal, max] = LEVELS.map((level) => Number(body[level]?.[field]));
    if (![min, ideal, max].every(Number.isFinite) || min < 0 || ideal <= 0) {
      return res.status(400).json({ error: `${field}: Min muss >= 0 und Ideal > 0 sein` });
    }
    if (!(min <= ideal && ideal <= max)) {
      return res.status(400).json({ error: `${field}: es muss Min <= Ideal <= Max gelten` });
    }
  }
  for (const [field, key] of Object.entries(KEYS)) {
    for (const level of LEVELS) {
      db.run(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [storeKey(level, key), Number(body[level][field])]
      );
    }
  }
  res.json(readTargets());
});

module.exports = router;
module.exports.readTargets = readTargets;
