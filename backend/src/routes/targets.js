const express = require('express');
const db = require('../db');
const { getSettings, setSetting } = require('../userctx');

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

function readTargets(userId) {
  const stored = getSettings(userId);
  const result = { min: {}, ideal: {}, max: {} };
  for (const [field, key] of Object.entries(KEYS)) {
    const ideal = Number(stored.get(storeKey('ideal', key))) || IDEAL_DEFAULTS[field];
    for (const level of LEVELS) {
      const v = stored.get(storeKey(level, key));
      result[level][field] = v != null ? Number(v) : defaultFor(level, ideal);
    }
  }
  return result;
}

router.get('/', (req, res) => res.json(readTargets(req.userId)));

// Validates and stores targets; every change is appended to the history.
function saveTargets(userId, body) {
  const bad = validate(body);
  if (bad) return bad;
  for (const [field, key] of Object.entries(KEYS)) {
    for (const level of LEVELS) setSetting(userId, storeKey(level, key), Number(body[level][field]));
  }
  const now = readTargets(userId);
  const last = db.get('SELECT data FROM target_history WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', [userId]);
  if (!last || last.data !== JSON.stringify(now)) {
    db.run('INSERT INTO target_history (id, user_id, data) VALUES (?, ?, ?)', [db.newId(), userId, JSON.stringify(now)]);
  }
  return null;
}

// [{ date, targets }] oldest first; the current state is added if nothing was recorded yet.
router.get('/history', (req, res) => {
  const rows = db.all('SELECT created_at, data FROM target_history WHERE user_id = ? ORDER BY created_at, rowid', [req.userId]);
  const out = rows.map((r) => ({ date: r.created_at.slice(0, 10), at: r.created_at, targets: JSON.parse(r.data) }));
  if (!out.length) out.push({ date: new Date().toISOString().slice(0, 10), at: new Date().toISOString(), targets: readTargets(req.userId) });
  res.json(out);
});

function validate(body) {
  for (const field of Object.keys(KEYS)) {
    const [min, ideal, max] = LEVELS.map((level) => Number(body?.[level]?.[field]));
    if (![min, ideal, max].every(Number.isFinite) || min < 0 || ideal <= 0) {
      return `${field}: Min muss >= 0 und Ideal > 0 sein`;
    }
    if (!(min <= ideal && ideal <= max)) {
      return `${field}: es muss Min <= Ideal <= Max gelten`;
    }
  }
  return null;
}

router.put('/', (req, res) => {
  const bad = saveTargets(req.userId, req.body ?? {});
  if (bad) return res.status(400).json({ error: bad });
  res.json(readTargets(req.userId));
});

module.exports = router;
module.exports.readTargets = readTargets;
module.exports.saveTargets = saveTargets;
