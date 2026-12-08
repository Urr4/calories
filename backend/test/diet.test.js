// Meal suggestion (pure + API) and diet optimization against a mock Ollama and
// mock web search (node --test).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { suggestMeal } = require('../src/suggest');

const targets = {
  min: { calories: 1600, saltG: 4.8, proteinG: 64, fatG: 56, carbsG: 200 },
  ideal: { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 },
  max: { calories: 2400, saltG: 7.2, proteinG: 96, fatG: 84, carbsG: 300 },
};
const ing = (id, name, kcal, protein, carbs, fat, salt) => ({
  id, name, calories_per_100g: kcal, protein_per_100g: protein, carbs_per_100g: carbs, fat_per_100g: fat, salt_per_100g: salt,
});
const ingredients = [
  ing('rice', 'Reis', 130, 2.7, 28, 0.3, 0),
  ing('chicken', 'Hähnchenbrust', 110, 23, 0, 1.5, 0.2),
  ing('salami', 'Salami', 450, 25, 1, 38, 4.5),
  ing('oil', 'Olivenöl', 884, 0, 0, 100, 0),
  ing('broccoli', 'Brokkoli', 34, 2.8, 7, 0.4, 0.02),
];
const zero = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, saltG: 0 };

test('suggestion fills the gap and avoids salty food', () => {
  const s = suggestMeal({ ingredients, consumed: zero, targets });
  assert.ok(s.items.length >= 2);
  assert.ok(s.total.calories > 300 && s.total.calories < 900, `kcal ${s.total.calories}`);
  assert.ok(s.total.saltG <= 2.4, `salt ${s.total.saltG}`);
  const salty = suggestMeal({ ingredients, consumed: { ...zero, saltG: 7 }, targets });
  assert.deepStrictEqual(salty.over, ['saltG']);
  assert.ok(!salty.items.some((i) => i.name === 'Salami'), 'salt is already over: no salami');
  assert.ok(salty.total.saltG < 0.5, `salt ${salty.total.saltG}`);
});

test('nutrients already over the ideal value are avoided', () => {
  const s = suggestMeal({ ingredients, consumed: { ...zero, fatG: 90, calories: 1200 }, targets });
  assert.deepStrictEqual(s.over, ['fatG']);
  assert.ok(!s.items.some((i) => i.name === 'Olivenöl' || i.name === 'Salami'));
  assert.ok(s.total.fatG < 10, `fat ${s.total.fatG}`);
});

test('exclude yields a different suggestion; nothing to add when all is reached', () => {
  const a = suggestMeal({ ingredients, consumed: zero, targets });
  const b = suggestMeal({ ingredients, consumed: zero, targets, exclude: a.items.map((i) => i.ingredientId) });
  assert.ok(b.items.every((i) => !a.items.some((x) => x.ingredientId === i.ingredientId)));
  const full = suggestMeal({ ingredients, consumed: { calories: 2500, proteinG: 100, carbsG: 300, fatG: 80, saltG: 7 }, targets });
  assert.deepStrictEqual(full.items, []);
});

let ollamaSrv, webSrv, server, base, dir, chatCalls;
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = { 'content-type': 'application/json' };
const post = (url, body) => fetch(base + url, { method: 'POST', headers: json, body: JSON.stringify(body) });
const reply = (res, obj) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ message: { content: JSON.stringify(obj) } })); };

before(async () => {
  ollamaSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url !== '/api/chat') return res.end('{"models":[]}');
      const p = JSON.parse(body);
      chatCalls.push(p);
      if (/Websuchen/.test(p.messages[0].content)) {
        return reply(res, { findings: [{ topic: 'Salz', issue: 'Salami täglich' }], queries: ['Salami Alternativen weniger Salz'] });
      }
      reply(res, {
        summary: 'Zu viel Salz.',
        recommendations: [{ title: 'Aufschnitt tauschen', problem: 'Salami', advice: 'Putenbrust statt Salami', sources: [1, 9] }],
      });
    });
  });
  webSrv = http.createServer((req, res) => {
    res.end('<div class="result results_links"><a class="result__a" href="https://example.org/a">Aufschnitt-Vergleich</a>' +
      '<a class="result__snippet">Putenbrust hat weniger Salz.</a></div>');
  });
  const [op, wp] = [await listen(ollamaSrv), await listen(webSrv)];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diet-test-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  server = spawn('node', [path.join(__dirname, '..', 'src', 'index.js')], {
    env: { ...process.env, PORT: String(port), HTTPS_PORT: String(port + 1), DB_PATH: path.join(dir, 'test.db'),
      OLLAMA_URL: `http://127.0.0.1:${op}`, WEBSEARCH_URL: `http://127.0.0.1:${wp}/` },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i += 1) {
    try { await fetch(`${base}/api/profile`); break; } catch { await sleep(200); }
  }
});

after(() => {
  server?.kill();
  ollamaSrv?.close();
  webSrv?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function seed() {
  const made = {};
  for (const [name, kcal, salt] of [['Salami', 450, 4.5], ['Reis', 130, 0]]) {
    const r = await post('/api/ingredients', {
      name, source: 'manual', caloriesPer100g: kcal, saltPer100g: salt, proteinPer100g: 10, carbsPer100g: 10, fatPer100g: 10,
    });
    assert.strictEqual(r.status, 201);
    made[name] = (await r.json()).id;
  }
  const m = await post('/api/meals', { date: '2026-01-05', text: 'Salami und Reis', items: [
    { ingredientId: made.Salami, quantityG: 100 }, { ingredientId: made.Reis, quantityG: 200 }] });
  assert.strictEqual(m.status, 201);
}

test('POST /api/suggest/meal uses stored ingredients and today\'s intake', async () => {
  const empty = await post('/api/suggest/meal', { date: '2026-01-05' });
  assert.strictEqual(empty.status, 409);
  await seed();
  const res = await post('/api/suggest/meal', { date: '2026-01-05' });
  assert.strictEqual(res.status, 200);
  const s = await res.json();
  assert.strictEqual(s.consumed.calories, 710);
  assert.ok(s.items.length > 0 && s.items.every((i) => i.ingredientId && i.quantityG > 0));
  assert.strictEqual((await post('/api/suggest/meal', { date: 'x' })).status, 400);
});

test('optimization: plan -> web search -> advice, with the user prompt', async () => {
  chatCalls = [];
  const start = await post('/api/optimize', { from: '2026-01-01', to: '2026-01-07', prompt: 'Ich bin in letzter Zeit viel müde' });
  assert.strictEqual(start.status, 202);
  const { jobId } = await start.json();
  let job;
  for (let i = 0; i < 100; i += 1) {
    job = await (await fetch(`${base}/api/optimize/${jobId}`)).json();
    if (job.status !== 'pending') break;
    await sleep(100);
  }
  assert.strictEqual(job.status, 'done', JSON.stringify(job));
  assert.strictEqual(job.webUsed, true);
  assert.strictEqual(job.days, 1);
  assert.strictEqual(job.recommendations[0].advice, 'Putenbrust statt Salami');
  assert.deepStrictEqual(job.recommendations[0].sources, [{ title: 'Aufschnitt-Vergleich', url: 'https://example.org/a' }]);
  assert.strictEqual(chatCalls.length, 2);
  assert.ok(chatCalls.every((c) => c.messages[1].content.includes('viel müde')));
  assert.ok(chatCalls[0].messages[1].content.includes('Salami'));
  assert.ok(chatCalls[1].messages[1].content.includes('Putenbrust hat weniger Salz'));
});

test('optimization: empty period and bad input are rejected readably', async () => {
  assert.strictEqual((await post('/api/optimize', { from: '2026-02-01', to: '2026-01-01' })).status, 400);
  const { jobId } = await (await post('/api/optimize', { from: '2025-01-01', to: '2025-01-07' })).json();
  let job;
  for (let i = 0; i < 50; i += 1) {
    job = await (await fetch(`${base}/api/optimize/${jobId}`)).json();
    if (job.status !== 'pending') break;
    await sleep(100);
  }
  assert.strictEqual(job.status, 'error');
  assert.match(job.error, /keine Mahlzeiten/);
});
