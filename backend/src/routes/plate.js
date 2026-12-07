const express = require('express');
const db = require('../db');
const ollama = require('../ollama');
const { nameKey } = require('../util');
const { toApi: ingredientToApi } = require('./ingredients');

const router = express.Router();

const MIN_SAMPLES = 3;
const MAX_SAMPLES = 10;
const FACTOR_RANGE = [0.5, 2];
const EXAMPLE_COUNT = 6;

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Systematic over-/underestimation per component: median of final/estimated
// over the last corrections of this (recognized) name, once enough exist.
function correctionFactor(key) {
  const rows = db.all(
    `SELECT i.estimated_g, i.final_g FROM plate_estimate_items i
     JOIN plate_estimates e ON e.id = i.estimate_id
     WHERE i.orig_name_key = ? AND i.estimated_g > 0 AND i.final_g > 0
       AND i.final_name IS NOT NULL AND lower(trim(i.final_name)) = i.orig_name_key
     ORDER BY e.created_at DESC, i.rowid DESC LIMIT ?`,
    [key, MAX_SAMPLES]
  );
  if (rows.length < MIN_SAMPLES) return 1;
  const f = median(rows.map((r) => r.final_g / r.estimated_g));
  return Math.min(Math.max(f, FACTOR_RANGE[0]), FACTOR_RANGE[1]);
}

// Recent corrections as short German sentences for the prompt.
function recentExamples() {
  const rows = db.all(
    `SELECT i.orig_name, i.estimated_g, i.final_name, i.final_g FROM plate_estimate_items i
     JOIN plate_estimates e ON e.id = i.estimate_id
     WHERE e.reviewed = 1 ORDER BY e.created_at DESC, i.rowid DESC LIMIT 60`
  );
  const lines = new Set();
  for (const r of rows) {
    const g = (v) => `${Math.round(v)} g`;
    if (r.orig_name == null) lines.add(`Fehlte: ${r.final_name} (${g(r.final_g)})`);
    else if (r.final_name == null) lines.add(`Fälschlich erkannt: ${r.orig_name}`);
    else if (nameKey(r.final_name) !== nameKey(r.orig_name)) lines.add(`Erkannt als „${r.orig_name}“, richtig: „${r.final_name}“`);
    else if (Math.abs(r.final_g - r.estimated_g) / r.estimated_g >= 0.1) lines.add(`${r.orig_name}: geschätzt ${g(r.estimated_g)}, tatsächlich ${g(r.final_g)}`);
    if (lines.size >= EXAMPLE_COUNT) break;
  }
  return [...lines];
}

// Photo in (base64 JPEG/PNG), recognized components with estimated grams out.
// quantityG already includes the learned correction, rawG is the model's own
// estimate (stored with the feedback so the factor does not feed on itself).
router.post('/estimate', async (req, res) => {
  const image = String(req.body?.image ?? '').replace(/^data:[^,]*,/, '');
  const plateCm = Number(req.body?.plateCm) || 26;
  const hint = String(req.body?.hint ?? '').trim().slice(0, 500);
  if (image.length < 100) return res.status(400).json({ error: 'image erforderlich' });
  if (!(plateCm >= 10 && plateCm <= 60)) return res.status(400).json({ error: 'Tellerdurchmesser muss zwischen 10 und 60 cm liegen' });

  try {
    const known = db.all("SELECT * FROM ingredients WHERE kind = 'ingredient' ORDER BY name");
    const items = await ollama.estimatePlate(image, {
      knownNames: known.map((k) => k.name), plateCm, examples: recentExamples(), hint,
    });
    const byKey = new Map(known.map((k) => [k.name_key, k]));
    const id = db.newId();
    db.run('INSERT INTO plate_estimates (id, plate_cm) VALUES (?, ?)', [id, plateCm]);
    res.json({
      estimateId: id,
      items: items.map((i) => {
        const ing = byKey.get(nameKey(i.name));
        const name = ing ? ing.name : i.name;
        // Amounts the user stated in the description are not corrected.
        const factor = i.given ? 1 : correctionFactor(nameKey(name));
        return {
          name, rawG: i.quantityG, quantityG: Math.max(Math.round(i.quantityG * factor), 1),
          adjusted: factor !== 1, given: i.given, ingredient: ing ? ingredientToApi(ing) : null,
        };
      }),
    });
  } catch (err) {
    console.error(`Plate estimate failed: ${err.message}`);
    res.status(502).json({ error: err.message || 'Foto-Analyse fehlgeschlagen' });
  }
});

// The reviewed list: rows with origName/rawG come from the model (name/quantityG
// is what the user ended up with, removed rows are flagged), rows without
// origName were added by the user.
router.post('/:id/feedback', (req, res) => {
  const est = db.get('SELECT id FROM plate_estimates WHERE id = ?', [req.params.id]);
  if (!est) return res.status(404).json({ error: 'Schätzung nicht gefunden' });
  const rows = Array.isArray(req.body?.items) ? req.body.items : [];
  const raw = db.getDb();
  raw.run('DELETE FROM plate_estimate_items WHERE estimate_id = ?', [est.id]);
  for (const r of rows) {
    if (r.given === true) continue; // amount came from the user's own description
    const origName = r.origName ? String(r.origName).trim() : null;
    const removed = r.removed === true;
    const q = Number(r.quantityG);
    const name = String(r.name ?? '').trim();
    if (!origName && (removed || !name)) continue;
    raw.run(
      `INSERT INTO plate_estimate_items (id, estimate_id, orig_name, orig_name_key, estimated_g, final_name, final_g)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [db.newId(), est.id, origName, origName ? nameKey(origName) : null,
        origName ? Number(r.rawG) || null : null,
        removed ? null : name, removed || !(q > 0) ? null : q]
    );
  }
  raw.run('UPDATE plate_estimates SET reviewed = 1 WHERE id = ?', [est.id]);
  db.saveDb();
  res.status(204).end();
});

module.exports = router;
module.exports.correctionFactor = correctionFactor;
