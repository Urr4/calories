const { default: fetch } = require('node-fetch');

const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.1';

const SYSTEM_PROMPT = `Du extrahierst aus der Beschreibung einer Mahlzeit die einzelnen Zutaten.
Antworte ausschließlich mit JSON der Form {"items":[{"name":"...","quantity_g":123}]}.
Regeln:
- "name" ist der deutsche Name der Zutat im Singular/üblicher Form, inkl. relevanter Eigenschaften wie Fettgehalt (z.B. "Milch 3,5%", "Haferflocken").
- "quantity_g" ist die Menge in Gramm als Zahl. Rechne Milliliter (Dichte ~1 g/ml), Esslöffel (15 g), Teelöffel (5 g), Scheiben, Stücke etc. sinnvoll in Gramm um.
- Fettgehalt, Sorte o.Ä. gehört in den Namen, nicht als eigene Zutat.
- Wird eine Zutat aus der Liste bekannter Zutaten gemeint, verwende exakt deren Schreibweise.`;

// Asks the LLM for the ingredients (name + grams) contained in a free-text
// meal description. knownNames are passed along so the model reuses existing
// spellings and already-decided ingredients don't need to be scanned again.
async function extractIngredients(text, knownNames = []) {
  const known = knownNames.length
    ? `\n\nBekannte Zutaten: ${knownNames.join('; ')}`
    : '';

  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      format: 'json',
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT + known },
        { role: 'user', content: text },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Ollama antwortete mit HTTP ${res.status}`);
  }
  const data = await res.json();
  return parseItems(data?.message?.content);
}

function parseItems(content) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('Die Antwort des Sprachmodells war kein gültiges JSON.');
  }
  const list = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(list)) {
    throw new Error('Die Antwort des Sprachmodells enthielt keine Zutatenliste.');
  }
  const items = list
    .map((i) => ({
      name: String(i?.name ?? '').trim(),
      quantityG: Number(i?.quantity_g ?? i?.quantityG),
    }))
    .filter((i) => i.name && Number.isFinite(i.quantityG) && i.quantityG > 0);
  if (!items.length) {
    throw new Error('Es konnten keine Zutaten erkannt werden.');
  }
  return items;
}

module.exports = { extractIngredients, parseItems, OLLAMA_URL, OLLAMA_MODEL };
