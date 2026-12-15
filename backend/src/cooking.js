// Conversion between cooked and raw weights (pasta 100 g dry ~ 220 g cooked).
// Factors (cooked weight / raw weight) are searched online once per food and stored.
const db = require('./db');
const ollama = require('./ollama');
const websearch = require('./websearch');
const { nameKey } = require('./util');

const STATE_LABEL = { raw: 'ungekocht', cooked: 'gekocht' };
const r1 = (v) => Math.round(v * 10) / 10;

async function getFactor(name) {
  const key = nameKey(name);
  const cached = db.get('SELECT factor FROM cooking_factors WHERE key = ?', [key]);
  if (cached) return cached.factor;
  const hits = await websearch.search(`${name} Gewicht roh ungekocht gekocht Faktor 100 g nach dem Kochen Gramm`, 5);
  if (!hits.length) throw new Error(`Im Netz wurde nichts zum Garfaktor von „${name}“ gefunden.`);
  const factor = await ollama.estimateCookingFactor(name, hits);
  db.run(
    `INSERT INTO cooking_factors (key, name, factor, source_url) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET factor = excluded.factor, source_url = excluded.source_url`,
    [key, name, factor, hits[0].url]
  );
  return factor;
}

// Quantity the nutrition values apply to. `state` is what the user entered ('cooked'|'raw'|null),
// `basis` what the stored per-100g values describe. Never throws: without a factor the
// quantity is used unchanged and the note says so.
async function toBasis(name, quantityG, state, basis) {
  if (!state || state === basis) return { quantityG, note: null };
  try {
    const factor = await getFactor(name);
    const converted = state === 'cooked' ? quantityG / factor : quantityG * factor;
    return {
      quantityG: converted,
      note: `${r1(quantityG)} g ${STATE_LABEL[state]} ≈ ${r1(converted)} g ${STATE_LABEL[basis]} (Faktor ${String(r1(factor * 100) / 100).replace('.', ',')})`,
    };
  } catch (err) {
    console.warn(`[cooking] no conversion for "${name}": ${err.message}`);
    return { quantityG, note: `Keine Umrechnung ${STATE_LABEL[state]}/${STATE_LABEL[basis]} möglich (${err.message})` };
  }
}

module.exports = { getFactor, toBasis, STATE_LABEL };
