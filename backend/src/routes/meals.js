const express = require('express');
const db = require('../db');
const ollama = require('../ollama');
const websearch = require('../websearch');
const { nameKey, keyFor } = require('../util');
const { toApi: ingredientToApi } = require('./ingredients');
const cooking = require('../cooking');
const units = require('../units');

const router = express.Router();

const NUTRIENTS = ['calories', 'salt_g', 'protein_g', 'carbs_g', 'fat_g'];

function mealToApi(meal, items) {
  return {
    id: meal.id,
    date: meal.entry_date,
    text: meal.text,
    createdAt: meal.created_at,
    portion: meal.portion ?? 1,
    kind: meal.kind ?? 'ingredients',
    calories: meal.calories,
    saltG: meal.salt_g,
    proteinG: meal.protein_g,
    carbsG: meal.carbs_g,
    fatG: meal.fat_g,
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      quantityG: i.quantity_g,
      estimated: !!i.estimated,
      note: i.note ?? null,
      unit: i.unit ?? null,
      unitCount: i.unit_count ?? null,
      calories: i.calories,
      saltG: i.salt_g,
      proteinG: i.protein_g,
      carbsG: i.carbs_g,
      fatG: i.fat_g,
    })),
  };
}

// Called when the user starts typing so the model is already loaded on submit.
router.post('/warmup', (req, res) => {
  ollama.warmUp();
  res.status(202).end();
});

// A multi-part dish without any number ("Gyrosteller (Gyros, Reis, Zaziki)") has
// no portions to read, so the model has to estimate them; typical portion sizes
// from a web search help it. Failures are ignored, the model then estimates alone.
async function portionHints(text) {
  if (/\d/.test(text) || (!/[,(]|\bund\b|\bmit\b/i.test(text) && text.split(/\s+/).length < 3)) return [];
  try {
    const hits = await Promise.race([
      websearch.search(`${text} Portion Gramm Gewicht Zutaten Menge pro Person`, 4),
      new Promise((resolve) => setTimeout(() => resolve([]), 6000)),
    ]);
    return hits.map((h) => ({ title: h.title.slice(0, 80), snippet: h.snippet.slice(0, 250) }));
  } catch (err) {
    console.warn(`[portion-hints] web search failed: ${err.message}`);
    return [];
  }
}

// Runs the LLM over the free text and splits the result into ingredients we
// already know (a barcode decision exists) and ones that still need a scan.
router.post('/parse', async (req, res) => {
  const text = String(req.body.text ?? '').trim();
  if (!text) return res.status(400).json({ error: 'text erforderlich' });

  try {
    const known = db.all("SELECT * FROM ingredients WHERE kind = 'ingredient' ORDER BY name");
    const hints = await portionHints(text);
    const items = await ollama.extractIngredients(text, known.map((k) => k.name), hints, units.overview());
    const byKey = new Map(known.map((k) => [k.name_key, k]));
    res.json({
      items: items.map((i) => {
        const ing = byKey.get(nameKey(i.name));
        const unit = units.normalizeUnit(i.unit);
        const count = unit ? i.count ?? 1 : null;
        // Personal weight of the unit (learned from corrections) beats the model's guess.
        const learned = unit ? units.resolve(unit, ing ? ing.name : i.name) : null;
        return {
          name: ing ? ing.name : i.name,
          quantityG: learned ? count * learned : i.quantityG,
          unit,
          count,
          unitNote: learned ? `${count} ${unit} = ${Math.round(count * learned)} g (je ${learned} g, aus deinen Einträgen)` : null,
          // Without any number in the text every amount is a guess.
          estimated: i.estimated || learned != null || !/\d/.test(text),
          state: i.state,
          ingredient: ing ? ingredientToApi(ing) : null,
        };
      }),
    });
  } catch (err) {
    console.error(`Meal parsing failed for "${String(req.body?.text ?? '').slice(0, 80)}": ${err.message}`);
    res.status(502).json({ error: err.message || 'Analyse fehlgeschlagen' });
  }
});

// Dish mode: finds an already stored dish for the text (same name or another
// spelling of it, decided by the LLM). Returns { dish: null } if none is known,
// the client then offers to look up the nutrition values.
router.post('/dish-lookup', async (req, res) => {
  const text = String(req.body.text ?? '').trim();
  if (!text) return res.status(400).json({ error: 'text erforderlich' });
  const dishes = db.all("SELECT * FROM ingredients WHERE kind = 'dish' ORDER BY name");
  const exact = dishes.find((d) => d.name_key === keyFor(text, 'dish'));
  if (exact) return res.json({ name: exact.name, dish: ingredientToApi(exact) });
  if (!dishes.length) return res.json({ name: text, dish: null });
  try {
    const match = await ollama.matchDish(text, dishes.map((d) => d.name));
    const found = match && dishes.find((d) => d.name === match);
    res.json({ name: found ? found.name : text, dish: found ? ingredientToApi(found) : null });
  } catch (err) {
    // Without the LLM only exact matches are possible; the user can still look the dish up.
    console.warn(`[dish-lookup] matching failed: ${err.message}`);
    res.json({ name: text, dish: null });
  }
});

// Saves a meal; nutrition is computed from the stored per-100g values.
// "Spekulier": values of a meal without saving it, plus the day's current totals.
router.post('/preview', (req, res, next) => previewMeal(req, res).catch(next));

async function previewMeal(req, res) {
  const { date, items } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Array.isArray(items)) {
    return res.status(400).json({ error: 'date und items erforderlich' });
  }
  const out = [];
  const total = { calories: 0, saltG: 0, proteinG: 0, carbsG: 0, fatG: 0 };
  for (const item of items) {
    const q = Number(item.quantityG);
    const ing = item.ingredientId ? db.get('SELECT * FROM ingredients WHERE id = ?', [item.ingredientId]) : null;
    if (!ing || !(q > 0)) {
      out.push({ name: item.name ?? '', quantityG: q || 0, known: false });
      continue;
    }
    const state = item.state === 'cooked' || item.state === 'raw' ? item.state : null;
    const conv = await cooking.toBasis(ing.name, q, state, ing.nutrition_state ?? 'raw');
    const f = conv.quantityG / 100;
    const n = {
      calories: ing.calories_per_100g * f,
      saltG: ing.salt_per_100g * f,
      proteinG: ing.protein_per_100g * f,
      carbsG: ing.carbs_per_100g * f,
      fatG: ing.fat_per_100g * f,
    };
    for (const k of Object.keys(total)) total[k] += n[k];
    out.push({ name: ing.name, quantityG: q, known: true, note: conv.note, ...n });
  }
  const day = db.get(
    `SELECT COALESCE(SUM(calories),0) AS calories, COALESCE(SUM(salt_g),0) AS saltG, COALESCE(SUM(protein_g),0) AS proteinG,
            COALESCE(SUM(carbs_g),0) AS carbsG, COALESCE(SUM(fat_g),0) AS fatG
     FROM meals WHERE user_id = ? AND entry_date = ?`,
    [req.userId, date]
  );
  res.json({ items: out, total, day });
}

router.post('/', (req, res, next) => saveMeal(req, res).catch(next));

async function saveMeal(req, res) {
  const { date, text, items } = req.body;
  const kind = req.body.kind === 'dish' ? 'dish' : 'ingredients';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !text || !Array.isArray(items) || !items.length) {
    return res.status(400).json({ error: 'date, text und items erforderlich' });
  }

  const rows = [];
  for (const item of items) {
    const ing = db.get('SELECT * FROM ingredients WHERE id = ?', [item.ingredientId]);
    const q = Number(item.quantityG);
    if (!ing || !(q > 0)) {
      return res.status(400).json({ error: 'ungültige Zutat oder Menge' });
    }
    // Entered cooked but stored raw (or vice versa): nutrition uses the converted amount.
    const state = item.state === 'cooked' || item.state === 'raw' ? item.state : null;
    const conv = await cooking.toBasis(ing.name, q, state, ing.nutrition_state ?? 'raw');
    const f = conv.quantityG / 100;
    rows.push({
      note: conv.note,
      unit: units.normalizeUnit(item.unit),
      unitCount: units.normalizeUnit(item.unit) && Number(item.unitCount) > 0 ? Number(item.unitCount) : null,
      id: db.newId(),
      ingredientId: ing.id,
      name: ing.name,
      quantityG: q,
      estimated: item.estimated === true,
      calories: ing.calories_per_100g * f,
      salt_g: ing.salt_per_100g * f,
      protein_g: ing.protein_per_100g * f,
      carbs_g: ing.carbs_per_100g * f,
      fat_g: ing.fat_per_100g * f,
    });
  }
  const total = (k) => rows.reduce((sum, r) => sum + r[k], 0);

  const mealId = db.newId();
  db.run(
    `INSERT INTO meals (id, entry_date, text, calories, salt_g, protein_g, carbs_g, fat_g, kind, user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [mealId, date, String(text), ...NUTRIENTS.map(total), kind, req.userId]
  );
  for (const r of rows) {
    db.run(
      `INSERT INTO meal_items (id, meal_id, ingredient_id, name, quantity_g, calories, salt_g,
         protein_g, carbs_g, fat_g, estimated, note, unit, unit_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.id, mealId, r.ingredientId, r.name, r.quantityG, r.calories, r.salt_g, r.protein_g,
        r.carbs_g, r.fat_g, r.estimated ? 1 : 0, r.note, r.unit, r.unitCount]
    );
  }
  const meal = db.get('SELECT * FROM meals WHERE id = ?', [mealId]);
  res.status(201).json(mealToApi(meal, db.all('SELECT * FROM meal_items WHERE meal_id = ?', [mealId])));
}

router.get('/', (req, res) => {
  const date = String(req.query.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date erforderlich' });
  const meals = db.all('SELECT * FROM meals WHERE user_id = ? AND entry_date = ? ORDER BY created_at', [req.userId, date]);
  res.json(
    meals.map((m) => mealToApi(m, db.all('SELECT * FROM meal_items WHERE meal_id = ?', [m.id])))
  );
});

// Copies a meal (with its stored item values) to another day.
router.post('/:id/copy', (req, res) => {
  const date = String(req.body?.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date erforderlich' });
  const meal = db.get('SELECT * FROM meals WHERE id = ?', [req.params.id]);
  if (!meal) return res.status(404).json({ error: 'Mahlzeit nicht gefunden' });
  const newId = db.newId();
  db.run(
    `INSERT INTO meals (id, entry_date, text, calories, salt_g, protein_g, carbs_g, fat_g, portion, kind, user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId, date, meal.text, ...NUTRIENTS.map((k) => meal[k]), meal.portion, meal.kind, req.userId]
  );
  for (const i of db.all('SELECT * FROM meal_items WHERE meal_id = ?', [meal.id])) {
    db.run(
      `INSERT INTO meal_items (id, meal_id, ingredient_id, name, quantity_g, calories, salt_g,
         protein_g, carbs_g, fat_g, estimated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [db.newId(), newId, i.ingredient_id, i.name, i.quantity_g, i.calories, i.salt_g, i.protein_g, i.carbs_g, i.fat_g, i.estimated]
    );
  }
  res.status(201).json(mealToApi(db.get('SELECT * FROM meals WHERE id = ?', [newId]), db.all('SELECT * FROM meal_items WHERE meal_id = ?', [newId])));
});

// Recomputes the meal totals from its items; removes the meal if no item is left.
function refreshMeal(mealId) {
  const items = db.all('SELECT * FROM meal_items WHERE meal_id = ?', [mealId]);
  if (!items.length) {
    db.run('DELETE FROM meals WHERE id = ?', [mealId]);
    return null;
  }
  const sums = NUTRIENTS.map((k) => items.reduce((sum, i) => sum + i[k], 0));
  db.run(
    'UPDATE meals SET calories = ?, salt_g = ?, protein_g = ?, carbs_g = ?, fat_g = ? WHERE id = ?',
    [...sums, mealId]
  );
  return mealToApi(db.get('SELECT * FROM meals WHERE id = ?', [mealId]), items);
}

// Changes the quantity of one item; its nutrition is scaled proportionally.
router.put('/:id/items/:itemId', (req, res) => {
  const item = db.get('SELECT * FROM meal_items WHERE id = ? AND meal_id = ?', [req.params.itemId, req.params.id]);
  const q = Number(req.body?.quantityG);
  if (!item) return res.status(404).json({ error: 'Eintrag nicht gefunden' });
  if (!(q > 0)) return res.status(400).json({ error: 'Menge muss größer als 0 sein' });
  const f = item.quantity_g > 0 ? q / item.quantity_g : 0;
  const ing = item.quantity_g > 0 ? null : db.get('SELECT * FROM ingredients WHERE id = ?', [item.ingredient_id]);
  const scaled = (k, per100) => (ing ? ing[per100] * (q / 100) : item[k] * f);
  db.run(
    `UPDATE meal_items SET estimated = 0, quantity_g = ?, calories = ?, salt_g = ?, protein_g = ?, carbs_g = ?, fat_g = ? WHERE id = ?`,
    [q, scaled('calories', 'calories_per_100g'), scaled('salt_g', 'salt_per_100g'),
      scaled('protein_g', 'protein_per_100g'), scaled('carbs_g', 'carbs_per_100g'),
      scaled('fat_g', 'fat_per_100g'), item.id]
  );
  // Correcting a counted item teaches the personal weight of its unit (before the quantity is replaced).
  if (item.unit && item.unit_count > 0 && Math.abs(q - item.quantity_g) > 0.5) {
    units.learn(item.unit, item.name, q / item.unit_count, 'correction');
  }
  res.json(refreshMeal(req.params.id));
});

// Sets the portion of the whole meal, e.g. 0.75 if only three quarters were
// eaten. The factor is absolute (relative to the meal as entered): the current
// portion is remembered, so 2 and then 3 results in 3x, not 6x.
router.put('/:id/portion', (req, res) => {
  const meal = db.get('SELECT id, portion FROM meals WHERE id = ?', [req.params.id]);
  const f = Number(req.body?.factor);
  if (!meal) return res.status(404).json({ error: 'Mahlzeit nicht gefunden' });
  if (!(f > 0) || f > 100) return res.status(400).json({ error: 'Anteil muss größer als 0 sein' });
  const r = f / (meal.portion || 1);
  console.log(`[portion] meal=${meal.id} ${meal.portion} -> ${f} (items x${r})`);
  // db.run persists the whole DB file after every statement; write once instead.
  const raw = db.getDb();
  raw.run(
    `UPDATE meal_items SET quantity_g = quantity_g * ?, calories = calories * ?, salt_g = salt_g * ?,
       protein_g = protein_g * ?, carbs_g = carbs_g * ?, fat_g = fat_g * ? WHERE meal_id = ?`,
    [r, r, r, r, r, r, req.params.id]
  );
  raw.run('UPDATE meals SET portion = ? WHERE id = ?', [f, req.params.id]);
  res.json(refreshMeal(req.params.id)); // persists
});

// Removes one item; the meal disappears with its last item (204 then).
router.delete('/:id/items/:itemId', (req, res) => {
  db.run('DELETE FROM meal_items WHERE id = ? AND meal_id = ?', [req.params.itemId, req.params.id]);
  const meal = refreshMeal(req.params.id);
  if (!meal) return res.status(204).end();
  res.json(meal);
});

router.delete('/:id', (req, res) => {
  db.run('DELETE FROM meal_items WHERE meal_id = ?', [req.params.id]);
  db.run('DELETE FROM meals WHERE id = ?', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
