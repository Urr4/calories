const express = require('express');
const db = require('../db');
const off = require('../openfoodfacts');
const usda = require('../usda');
const ollama = require('../ollama');
const { nameKey } = require('../util');

const router = express.Router();

function toApi(row) {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode,
    source: row.source,
    productName: row.product_name,
    caloriesPer100g: row.calories_per_100g,
    saltPer100g: row.salt_per_100g,
    proteinPer100g: row.protein_per_100g,
    carbsPer100g: row.carbs_per_100g,
    fatPer100g: row.fat_per_100g,
  };
}

const NUTRIENT_FIELDS = ['caloriesPer100g', 'saltPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g'];

// Search for candidates outside our own DB: ?source=off (Open Food Facts) or
// ?source=usda (generic foods, translated to German via Ollama).
router.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const source = String(req.query.source ?? '');
  if (!q || !['off', 'usda'].includes(source)) {
    return res.status(400).json({ error: 'q und source (off|usda) erforderlich' });
  }
  try {
    if (source === 'off') {
      return res.json(await off.searchProducts(q));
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

function upsert(name, v) {
  const key = nameKey(name);
  const existing = db.get('SELECT id FROM ingredients WHERE name_key = ?', [key]);
  const id = existing ? existing.id : db.newId();
  db.run(
    `INSERT INTO ingredients (id, name_key, name, barcode, product_name, calories_per_100g,
       salt_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, source, source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name_key) DO UPDATE SET
       barcode = excluded.barcode, product_name = excluded.product_name,
       calories_per_100g = excluded.calories_per_100g, salt_per_100g = excluded.salt_per_100g,
       protein_per_100g = excluded.protein_per_100g, carbs_per_100g = excluded.carbs_per_100g,
       fat_per_100g = excluded.fat_per_100g, source = excluded.source,
       source_id = excluded.source_id`,
    [id, key, name, v.barcode ?? null, v.productName ?? null, v.caloriesPer100g, v.saltPer100g,
      v.proteinPer100g, v.carbsPer100g, v.fatPer100g, v.source, v.sourceId ?? null]
  );
  return toApi(db.get('SELECT * FROM ingredients WHERE id = ?', [id]));
}

// Stores the decision "ingredient <name> is this product/food" and caches its
// nutrition values. Body is either { name, barcode } (Open Food Facts lookup)
// or { name, source: 'usda'|'manual', sourceId?, productName?, ...nutrients }.
router.post('/', async (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'name erforderlich' });

  const source = req.body.source;
  if (source === 'usda' || source === 'manual') {
    const v = { source, sourceId: req.body.sourceId, productName: req.body.productName };
    for (const f of NUTRIENT_FIELDS) {
      const n = Number(req.body[f]);
      if (!Number.isFinite(n) || n < 0 || n > 10000) {
        return res.status(400).json({ error: `${f} muss eine Zahl >= 0 sein` });
      }
      v[f] = n;
    }
    return res.status(201).json(upsert(name, v));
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
      fatPer100g: product.fatPer100g,
    }));
  } catch (err) {
    console.error('Ingredient lookup failed', err);
    res.status(502).json({ error: 'Abfrage bei Open Food Facts fehlgeschlagen.' });
  }
});

module.exports = router;
module.exports.toApi = toApi;
