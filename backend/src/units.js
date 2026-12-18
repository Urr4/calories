// Personal weights of counted units ("eine Dose" = 240 g for me, not 400 g).
// Samples come from corrections of a meal item's quantity (strong signal) and from
// meals entered before (history). A weight is resolved per ingredient first, then per unit.
const db = require('./db');
const { nameKey } = require('./util');

const UNITS = [
  ['Dose', /^dosen?$/], ['Becher', /^bechern?$/], ['Glas', /^(?:glas|gläser|glaeser)$/], ['Scheibe', /^scheiben?$/],
  ['Stück', /^st(?:ü|ue)ck(?:e|en)?$/], ['Packung', /^packung(?:en)?$/], ['Tasse', /^tassen?$/],
  ['Schale', /^schalen?$/], ['Riegel', /^riegeln?$/], ['Handvoll', /^handvoll$/], ['Schüssel', /^sch(?:ü|ue)ssel(?:n)?$/],
  ['Teller', /^tellern?$/], ['Tüte', /^t(?:ü|ue)ten?$/], ['Flasche', /^flaschen?$/], ['Kugel', /^kugeln?$/],
];
const NUMBER_WORDS = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, halbe: 0.5, halbes: 0.5, halben: 0.5 };
const WINDOW = 10;

function normalizeUnit(raw) {
  const w = String(raw ?? '').trim().toLowerCase();
  const hit = UNITS.find(([, re]) => re.test(w));
  return hit ? hit[0] : null;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function learn(unit, ingredientName, grams, source) {
  const u = normalizeUnit(unit);
  if (!u || !(grams > 0) || grams > 5000) return;
  db.run('INSERT INTO unit_samples (id, unit, ingredient_key, grams, source) VALUES (?, ?, ?, ?, ?)',
    [db.newId(), u, nameKey(ingredientName), Math.round(grams), source]);
}

function recent(where, params) {
  return db.all(`SELECT grams FROM unit_samples WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT ${WINDOW}`, params).map((r) => r.grams);
}

// Grams for one `unit` of `ingredientName`, or null if nothing is known.
// Corrections win; entries from history count once they agree on at least two samples.
function resolve(unit, ingredientName) {
  const u = normalizeUnit(unit);
  if (!u) return null;
  const key = nameKey(ingredientName);
  for (const [where, params] of [
    ["unit = ? AND ingredient_key = ? AND source = 'correction'", [u, key]],
    ["unit = ? AND source = 'correction'", [u]],
    ["unit = ? AND ingredient_key = ? AND source = 'history'", [u, key]],
  ]) {
    const xs = recent(where, params);
    if (xs.length && (where.includes('correction') || xs.length >= 2)) return Math.round(median(xs));
  }
  return null;
}

// Per-unit weights across ingredients (corrections only), shown to the model as a hint.
function overview() {
  const units = db.all("SELECT DISTINCT unit FROM unit_samples WHERE source = 'correction'").map((r) => r.unit);
  return units.map((unit) => ({ unit, grams: Math.round(median(recent("unit = ? AND source = 'correction'", [unit]))) }));
}

// One-time reading of earlier meals: "2 Dosen Mais" with an item containing "mais".
function backfill() {
  if (db.get("SELECT 1 AS x FROM text_settings WHERE key = 'units_backfilled'")) return;
  const re = new RegExp(`(\\d+(?:[.,]\\d+)?|(?:${Object.keys(NUMBER_WORDS).join('|')})(?=\\s))\\s*(\\p{L}+)\\s+(?:(?:von|mit)\\s+)?(\\p{L}+)`, 'giu');
  for (const meal of db.all("SELECT id, text FROM meals WHERE kind = 'ingredients'")) {
    const items = db.all('SELECT name, quantity_g FROM meal_items WHERE meal_id = ?', [meal.id]);
    for (const m of meal.text.matchAll(re)) {
      const unit = normalizeUnit(m[2]);
      const count = NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1].replace(',', '.'));
      if (!unit || !(count > 0)) continue;
      const word = m[3].toLowerCase().slice(0, 5);
      const item = items.find((i) => i.name.toLowerCase().includes(word)) ?? (items.length === 1 ? items[0] : null);
      if (item) learn(unit, item.name, item.quantity_g / count, 'history');
    }
  }
  db.run("INSERT INTO text_settings (key, value) VALUES ('units_backfilled', '1')");
}

module.exports = { normalizeUnit, learn, resolve, overview, backfill };
