const express = require('express');
const db = require('../db');
const off = require('../openfoodfacts');
const { nameKey } = require('../util');

const router = express.Router();

function toApi(row) {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode,
    productName: row.product_name,
    caloriesPer100g: row.calories_per_100g,
    saltPer100g: row.salt_per_100g,
    proteinPer100g: row.protein_per_100g,
    carbsPer100g: row.carbs_per_100g,
    fatPer100g: row.fat_per_100g,
  };
}

// Stores the decision "ingredient <name> is the Open Food Facts product with
// this barcode" and caches its nutrition values.
router.post('/', async (req, res) => {
  const name = String(req.body.name ?? '').trim();
  const barcode = String(req.body.barcode ?? '').trim();
  if (!name || !/^\d{6,14}$/.test(barcode)) {
    return res.status(400).json({ error: 'name und gültiger barcode erforderlich' });
  }

  try {
    const product = await off.lookupBarcode(barcode);
    if (!product) {
      return res.status(404).json({ error: `Kein Produkt für Barcode ${barcode} gefunden.` });
    }
    const key = nameKey(name);
    const existing = db.get('SELECT id FROM ingredients WHERE name_key = ?', [key]);
    const id = existing ? existing.id : db.newId();
    db.run(
      `INSERT INTO ingredients (id, name_key, name, barcode, product_name, calories_per_100g,
         salt_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(name_key) DO UPDATE SET
         barcode = excluded.barcode, product_name = excluded.product_name,
         calories_per_100g = excluded.calories_per_100g, salt_per_100g = excluded.salt_per_100g,
         protein_per_100g = excluded.protein_per_100g, carbs_per_100g = excluded.carbs_per_100g,
         fat_per_100g = excluded.fat_per_100g`,
      [id, key, name, barcode, product.name, product.caloriesPer100g, product.saltPer100g,
        product.proteinPer100g, product.carbsPer100g, product.fatPer100g]
    );
    res.status(201).json(toApi(db.get('SELECT * FROM ingredients WHERE id = ?', [id])));
  } catch (err) {
    console.error('Ingredient lookup failed', err);
    res.status(502).json({ error: 'Abfrage bei Open Food Facts fehlgeschlagen.' });
  }
});

module.exports = router;
module.exports.toApi = toApi;
