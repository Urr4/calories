// Real check against a running Ollama with the vision model:
//   node test/plate.live.js path/to/plate.jpg ["Beschreibung"]
// Env: OLLAMA_URL (default http://localhost:11434), OLLAMA_VISION_MODEL.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const db = require('../src/db');
const ollama = require('../src/ollama');

const [file, hint = ''] = process.argv.slice(2);
if (!file) {
  console.error('Aufruf: node test/plate.live.js <bild.jpg> ["Beschreibung"]');
  process.exit(2);
}

(async () => {
  await db.initDb(path.join(os.tmpdir(), `plate-live-${process.pid}.db`)); // throwaway DB (settings only)
  const image = fs.readFileSync(file).toString('base64');
  const started = Date.now();
  const items = await ollama.estimatePlate(image, { hint });
  console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.table(items.map((i) => ({ name: i.name, gramm: i.quantityG, genannt: i.given })));
})().catch((err) => {
  console.error(`FEHLER: ${err.message}`);
  process.exit(1);
});
