// Normalizes an ingredient name so differently capitalized/spaced spellings
// map to the same stored decision.
function nameKey(name) {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

// Dishes live in the same table as ingredients; the prefix keeps "Pizza" the
// ingredient and "Pizza" the dish apart (name_key is unique).
const DISH_PREFIX = 'gericht: ';
const keyFor = (name, kind) => (kind === 'dish' ? DISH_PREFIX : '') + nameKey(name);

module.exports = { nameKey, keyFor, DISH_PREFIX };
