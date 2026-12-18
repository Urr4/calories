const express = require('express');
const db = require('../db');
const off = require('../openfoodfacts');
const usda = require('../usda');
const ollama = require('../ollama');
const websearch = require('../websearch');
const { nameKey, keyFor } = require('../util');

const router = express.Router();

function toApi(row) {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode,
    source: row.source,
    kind: row.kind ?? 'ingredient',
    accuracy: row.accuracy ?? 'precise',
    nutritionState: row.nutrition_state ?? 'raw',
    productName: row.product_name,
    caloriesPer100g: row.calories_per_100g,
    saltPer100g: row.salt_per_100g,
    proteinPer100g: row.protein_per_100g,
    carbsPer100g: row.carbs_per_100g,
    fatPer100g: row.fat_per_100g,
    fiberPer100g: row.fiber_per_100g ?? null,
  };
}

const NUTRIENT_FIELDS = ['caloriesPer100g', 'saltPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g'];

const kindOf = (v) => (v === 'dish' ? 'dish' : 'ingredient');
const stateOf = (v) => (v === 'cooked' ? 'cooked' : 'raw');
const accuracyOf = (v) => (v === 'estimated' ? 'estimated' : 'precise');
// Values estimated online are 'estimated'; scanned, database or manual values are 'precise'.
const accuracyForSource = (source) => (source === 'web' ? 'estimated' : 'precise');

// All stored ingredients and dishes, optionally filtered by name (?q=) and
// kind (?kind=ingredient|dish) and accuracy (?accuracy=precise|estimated).
router.get('/', (req, res) => {
  const q = nameKey(String(req.query.q ?? ''));
  const rows = db.all('SELECT * FROM ingredients ORDER BY name COLLATE NOCASE');
  const kind = req.query.kind ? kindOf(req.query.kind) : null;
  const accuracy = req.query.accuracy ? accuracyOf(req.query.accuracy) : null;
  res.json(
    rows
      .filter((r) => nameKey(r.name).includes(q) && (!kind || r.kind === kind) && (!accuracy || r.accuracy === accuracy))
      .map(toApi)
  );
});

function readNutrients(body) {
  const v = {};
  for (const f of NUTRIENT_FIELDS) {
    const n = Number(body[f]);
    if (body[f] === '' || body[f] == null || !Number.isFinite(n) || n < 0 || n > 10000) {
      return { error: `${f} muss eine Zahl >= 0 sein` };
    }
    v[f] = n;
  }
  // Fibre is optional (blank = unknown, asked for when the ingredient is used).
  const fiber = body.fiberPer100g;
  if (fiber === '' || fiber == null) {
    v.fiberPer100g = null;
  } else if (Number.isFinite(Number(fiber)) && Number(fiber) >= 0 && Number(fiber) <= 100) {
    v.fiberPer100g = Number(fiber);
  } else {
    return { error: 'fiberPer100g muss eine Zahl zwischen 0 und 100 sein' };
  }
  return { values: v };
}

// Corrects a stored ingredient (name and/or nutrition per 100 g). Meals that
// were already saved keep the values they were computed with.
router.put('/:id', (req, res) => {
  const existing = db.get('SELECT * FROM ingredients WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Zutat nicht gefunden' });
  const name = String(req.body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'name erforderlich' });
  const { values, error } = readNutrients(req.body);
  if (error) return res.status(400).json({ error });
  const kind = req.body.kind ? kindOf(req.body.kind) : existing.kind;
  const accuracy = req.body.accuracy ? accuracyOf(req.body.accuracy) : existing.accuracy;
  const nutritionState = req.body.nutritionState ? stateOf(req.body.nutritionState) : existing.nutrition_state;
  const key = keyFor(name, kind);
  const clash = db.get('SELECT id FROM ingredients WHERE name_key = ? AND id <> ?', [key, existing.id]);
  if (clash) return res.status(409).json({ error: `Es gibt bereits eine Zutat „${name}“.` });
  db.run(
    `UPDATE ingredients SET name = ?, name_key = ?, calories_per_100g = ?, salt_per_100g = ?,
       protein_per_100g = ?, carbs_per_100g = ?, fat_per_100g = ?, kind = ?, accuracy = ?, nutrition_state = ?, fiber_per_100g = ? WHERE id = ?`,
    [name, key, values.caloriesPer100g, values.saltPer100g, values.proteinPer100g,
      values.carbsPer100g, values.fatPer100g, kind, accuracy, nutritionState,
      'fiberPer100g' in req.body ? values.fiberPer100g : existing.fiber_per_100g, existing.id]
  );
  res.json(toApi(db.get('SELECT * FROM ingredients WHERE id = ?', [existing.id])));
});

// Estimates the fibre content of a stored ingredient online (nothing is saved yet).
router.post('/:id/estimate-fiber', async (req, res) => {
  const row = db.get('SELECT name FROM ingredients WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Zutat nicht gefunden' });
  try {
    const hits = await websearch.search(`${row.name} Ballaststoffe pro 100g`, 5).catch(() => []);
    res.json({ fiberPer100g: await ollama.estimateFiber(row.name, hits) });
  } catch (err) {
    console.error(`Fiber estimate failed: ${err.message}`);
    res.status(502).json({ error: err.message || 'Schätzung fehlgeschlagen' });
  }
});

// Sets only the fibre value (the prompt that asks for it when an ingredient is used).
router.put('/:id/fiber', (req, res) => {
  const f = Number(req.body?.fiberPer100g);
  if (!db.get('SELECT 1 AS x FROM ingredients WHERE id = ?', [req.params.id])) return res.status(404).json({ error: 'Zutat nicht gefunden' });
  if (req.body?.fiberPer100g === '' || req.body?.fiberPer100g == null || !(f >= 0 && f <= 100)) {
    return res.status(400).json({ error: 'Ballaststoffe müssen zwischen 0 und 100 g liegen' });
  }
  db.run('UPDATE ingredients SET fiber_per_100g = ? WHERE id = ?', [f, req.params.id]);
  res.json(toApi(db.get('SELECT * FROM ingredients WHERE id = ?', [req.params.id])));
});

router.delete('/:id', (req, res) => {
  db.run('DELETE FROM ingredients WHERE id = ?', [req.params.id]);
  res.status(204).end();
});

// Looks up a scanned barcode without storing anything, so the user can check
// (and correct) the values before they are saved.
router.get('/lookup', async (req, res) => {
  const barcode = String(req.query.barcode ?? '').trim();
  if (!/^\d{6,14}$/.test(barcode)) return res.status(400).json({ error: 'gültiger barcode erforderlich' });
  try {
    const product = await off.lookupBarcode(barcode);
    if (!product) return res.status(404).json({ error: `Kein Produkt für Barcode ${barcode} gefunden.` });
    res.json(product);
  } catch (err) {
    console.error('Barcode lookup failed', err);
    res.status(502).json({ error: 'Abfrage bei Open Food Facts fehlgeschlagen.' });
  }
});

// Search for candidates outside our own DB: ?source=off (Open Food Facts),
// ?source=usda (generic foods, translated to German via Ollama) or
// ?source=web (web search, Ollama averages the nutrition found in the hits).
router.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const source = String(req.query.source ?? '');
  if (!q || !['off', 'usda', 'web'].includes(source)) {
    return res.status(400).json({ error: 'q und source (off|usda|web) erforderlich' });
  }
  try {
    if (source === 'off') {
      return res.json(await off.searchProducts(q));
    }
    if (source === 'web') {
      const hits = await websearch.search(`${q} Nährwerte pro 100g durchschnittlich`);
      if (!hits.length) return res.json([]);
      const n = await ollama.estimateNutrition(q, hits);
      return res.json([{
        source: 'web',
        sourceId: hits[0].url,
        name: q,
        caloriesPer100g: n.calories,
        proteinPer100g: n.protein,
        fatPer100g: n.fat,
        carbsPer100g: n.carbs,
        saltPer100g: n.salt,
        fiberPer100g: n.fiber,
        sources: hits.map(({ title, url }) => ({ title, url })),
      }]);
    }
    const [english] = await ollama.translate([q], 'Deutsch', 'Englisch');
    const foods = await usda.searchFoods(english);
    const german = await ollama.translate(foods.map((f) => f.name), 'Englisch', 'Deutsch');
    res.json(foods.map((f, i) => ({ ...f, originalName: f.name, name: german[i] })));
  } catch (err) {
    console.error('Ingredient search failed', err);
    res.status(502).json({ error: err.message || 'Suche fehlgeschlagen.' });
  }
});

// Package/OFF values are raw (dry); USDA entries often describe cooked food.
const stateForSource = (v) => (v.source === 'usda' && /cooked|gekocht|gegart/i.test(`${v.productName ?? ''} ${v.originalName ?? ''}`) ? 'cooked' : 'raw');

function upsert(name, v, kind = 'ingredient') {
  const key = keyFor(name, kind);
  const existing = db.get('SELECT id FROM ingredients WHERE name_key = ?', [key]);
  const id = existing ? existing.id : db.newId();
  db.run(
    `INSERT INTO ingredients (id, name_key, name, barcode, product_name, calories_per_100g,
       salt_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, source, source_id, kind, accuracy, nutrition_state, fiber_per_100g)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name_key) DO UPDATE SET
       barcode = excluded.barcode, product_name = excluded.product_name,
       calories_per_100g = excluded.calories_per_100g, salt_per_100g = excluded.salt_per_100g,
       protein_per_100g = excluded.protein_per_100g, carbs_per_100g = excluded.carbs_per_100g,
       fat_per_100g = excluded.fat_per_100g, source = excluded.source,
       source_id = excluded.source_id, accuracy = excluded.accuracy, nutrition_state = excluded.nutrition_state,
       fiber_per_100g = excluded.fiber_per_100g`,
    [id, key, name, v.barcode ?? null, v.productName ?? null, v.caloriesPer100g, v.saltPer100g,
      v.proteinPer100g, v.carbsPer100g, v.fatPer100g, v.source, v.sourceId ?? null, kind, accuracyForSource(v.source), v.nutritionState ?? stateForSource(v), v.fiberPer100g ?? null]
  );
  return toApi(db.get('SELECT * FROM ingredients WHERE id = ?', [id]));
}

// Stores the decision "ingredient <name> is this product/food" and caches its
// nutrition values. Body is either { name, barcode } (Open Food Facts lookup)
// or { name, source: 'usda'|'manual', sourceId?, productName?, ...nutrients };
// kind ('ingredient' default | 'dish') says whether name is an ingredient or a finished dish.
router.post('/', async (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'name erforderlich' });

  const source = req.body.source;
  if (source === 'usda' || source === 'manual' || source === 'web' || source === 'openfoodfacts') {
    const v = { source, sourceId: req.body.sourceId, productName: req.body.productName, originalName: req.body.originalName };
    if (req.body.nutritionState) v.nutritionState = stateOf(req.body.nutritionState);
    if (source === 'openfoodfacts') v.barcode = String(req.body.barcode ?? '').trim() || null;
    const parsed = readNutrients(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    Object.assign(v, parsed.values);
    return res.status(201).json(upsert(name, v, kindOf(req.body.kind)));
  }

  const barcode = String(req.body.barcode ?? '').trim();
  if (!/^\d{6,14}$/.test(barcode)) {
    return res.status(400).json({ error: 'name und gültiger barcode erforderlich' });
  }
  try {
    const product = await off.lookupBarcode(barcode);
    if (!product) {
      return res.status(404).json({ error: `Kein Produkt für Barcode ${barcode} gefunden.` });
    }
    res.status(201).json(upsert(name, {
      source: 'openfoodfacts', sourceId: barcode, barcode, productName: product.name,
      caloriesPer100g: product.caloriesPer100g, saltPer100g: product.saltPer100g,
      proteinPer100g: product.proteinPer100g, carbsPer100g: product.carbsPer100g,
      fatPer100g: product.fatPer100g, fiberPer100g: product.fiberPer100g ?? null,
    }, kindOf(req.body.kind)));
  } catch (err) {
    console.error('Ingredient lookup failed', err);
    res.status(502).json({ error: 'Abfrage bei Open Food Facts fehlgeschlagen.' });
  }
});

module.exports = router;
module.exports.toApi = toApi;
