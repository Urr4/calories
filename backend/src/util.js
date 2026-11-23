// Normalizes an ingredient name so differently capitalized/spaced spellings
// map to the same stored decision.
function nameKey(name) {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

module.exports = { nameKey };
