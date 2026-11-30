const { default: fetch } = require('node-fetch');

const db = require('./db');

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || 'http://stefans-pc:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:7b';

// Loading the model takes ~25 s, answering <1 s: keep it in VRAM between meals.
const KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE || '60m';

const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 120000;

const SYSTEM_PROMPT = `Du extrahierst aus der Beschreibung einer Mahlzeit die einzelnen Zutaten.
Antworte ausschließlich mit JSON der Form {"items":[{"name":"...","quantity_g":123}]}.
Regeln:
- "name" ist der deutsche Name der Zutat im Singular/üblicher Form, inkl. relevanter Eigenschaften wie Fettgehalt (z.B. "Milch 3,5%", "Haferflocken").
- "quantity_g" ist die Menge in Gramm als Zahl. Rechne Milliliter (Dichte ~1 g/ml), Esslöffel (15 g), Teelöffel (5 g), Scheiben, Stücke etc. sinnvoll in Gramm um.
- Fettgehalt, Sorte o.Ä. gehört in den Namen, nicht als eigene Zutat.
- Wird eine Zutat aus der Liste bekannter Zutaten gemeint, verwende exakt deren Schreibweise.
- WICHTIG: Jede genannte Zutat bekommt einen eigenen Eintrag, auch Fette, Öle, Gewürze und Beilagen nach "mit"/"und" (z.B. "Ghee", "Öl", "Salz"). Lass nie etwas weg.
- Bei Stückzahlen ist quantity_g die Gesamtmenge: Ein Ei wiegt ca. 60 g, "3 Eier" sind also 180 g.
- Nur Gerichte, die ein einzelnes Wort sind (z.B. "Spiegelei", "Rührei"), zerlegst du in ihre Zutaten: "Spiegelei" -> Ei (60 g) und Butter (5 g). Nennt der Nutzer die Zutaten selbst, übernimmst du genau seine Angaben und fügst nichts hinzu.
- Zubereitungsarten (gekocht, gebraten, roh) sind keine Zutaten und gehören nicht in den Namen.

Beispiele:
"3 Eier mit 1 TL Ghee" -> {"items":[{"name":"Ei","quantity_g":180},{"name":"Ghee","quantity_g":5}]}
"Spiegelei" -> {"items":[{"name":"Ei","quantity_g":60},{"name":"Butter","quantity_g":5}]}
"2 Scheiben Brot mit Butter und Käse" -> {"items":[{"name":"Brot","quantity_g":60},{"name":"Butter","quantity_g":10},{"name":"Käse","quantity_g":30}]}`;

// The URL is maintained in the app's config menu; falls back to the default.
function getOllamaUrl() {
  const row = db.get('SELECT value FROM text_settings WHERE key = ?', ['ollama_url']);
  return (row ? row.value : DEFAULT_OLLAMA_URL).replace(/\/$/, '');
}

function setOllamaUrl(url) {
  db.run(
    `INSERT INTO text_settings (key, value) VALUES ('ollama_url', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [url]
  );
}

// Asks the LLM for the ingredients (name + grams) contained in a free-text
// meal description. knownNames are passed along so the model reuses existing
// spellings and already-decided ingredients don't need to be scanned again.
async function extractIngredients(text, knownNames = []) {
  const known = knownNames.length
    ? `\n\nBekannte Zutaten: ${knownNames.join('; ')}`
    : '';

  const res = await fetch(`${getOllamaUrl()}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      format: 'json',
      keep_alive: KEEP_ALIVE,
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT + known },
        { role: 'user', content: text },
      ],
    }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Ollama antwortete mit HTTP ${res.status}`);
  }
  const data = await res.json();
  return parseItems(data?.message?.content);
}

// Loads the model into memory ahead of time (empty prompt, no generation).
// Fire-and-forget: failures are irrelevant, the real request will retry.
function warmUp() {
  fetch(`${getOllamaUrl()}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: OLLAMA_MODEL, keep_alive: KEEP_ALIVE }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
  }).catch(() => {});
}

// Translates a list of short texts (ingredient names). Never throws: on any
// failure the originals are returned so the search still works untranslated.
async function translate(texts, from, to) {
  if (!texts.length) return texts;
  try {
    const res = await fetch(`${getOllamaUrl()}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        format: 'json',
        keep_alive: KEEP_ALIVE,
        options: { temperature: 0 },
        messages: [
          {
            role: 'system',
            content: `Übersetze Lebensmittelbezeichnungen von ${from} nach ${to}. Antworte ausschließlich mit JSON der Form {"translations":["..."]} mit genau so vielen Einträgen wie die Eingabe, in derselben Reihenfolge.`,
          },
          { role: 'user', content: JSON.stringify(texts) },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return texts;
    const data = await res.json();
    const out = JSON.parse(data?.message?.content).translations;
    if (!Array.isArray(out) || out.length !== texts.length) return texts;
    return out.map((t, i) => (typeof t === 'string' && t.trim() ? t.trim() : texts[i]));
  } catch {
    return texts;
  }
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

module.exports = { warmUp, extractIngredients, translate, parseItems, getOllamaUrl, setOllamaUrl, DEFAULT_OLLAMA_URL };
