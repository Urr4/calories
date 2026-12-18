const express = require('express');
const db = require('../db');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toApi = (r) => ({ id: r.id, date: r.entry_date, weightKg: r.weight_kg });

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Measurements in ascending order. Without from/to the last `limit` (default 10)
// measurements are returned; with from and/or to every measurement in that range.
router.get('/', (req, res) => {
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to)) || (from && to && from > to)) {
    return res.status(400).json({ error: 'from und to müssen gültige Daten (YYYY-MM-DD) sein' });
  }
  const order = 'ORDER BY entry_date DESC, created_at DESC, rowid DESC';
  let rows;
  if (from || to) {
    rows = db.all(
      `SELECT * FROM weights WHERE user_id = ? AND entry_date >= ? AND entry_date <= ? ${order}`,
      [req.userId, from || '0000-01-01', to || '9999-12-31']
    );
  } else {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 1000);
    rows = db.all(`SELECT * FROM weights WHERE user_id = ? ${order} LIMIT ?`, [req.userId, limit]);
  }
  res.json(rows.reverse().map(toApi));
});

// Stores a measurement with today's date.
router.post('/', (req, res) => {
  const kg = Number(req.body?.weightKg);
  if (!Number.isFinite(kg) || kg < 20 || kg > 500) {
    return res.status(400).json({ error: 'Gewicht muss zwischen 20 und 500 kg liegen' });
  }
  const id = db.newId();
  db.run('INSERT INTO weights (id, entry_date, weight_kg, user_id) VALUES (?, ?, ?, ?)', [id, today(), Math.round(kg * 10) / 10, req.userId]);
  res.status(201).json(toApi(db.get('SELECT * FROM weights WHERE id = ?', [id])));
});

module.exports = router;
