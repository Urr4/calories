// Meal suggestion (pure + API) and diet optimization against a mock Ollama and
// mock web search (node --test).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { resolveDish, mealGoal, usableIngredients } = require('../src/suggest');

const targets = {
  min: { calories: 1600, saltG: 4.8, proteinG: 64, fatG: 56, carbsG: 200 },
  ideal: { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 },
  max: { calories: 2400, saltG: 7.2, proteinG: 96, fatG: 84, carbsG: 300 },
};
const ing = (id, name, kcal) => ({
  id, name, calories_per_100g: kcal, protein_per_100g: 10, carbs_per_100g: 10, fat_per_100g: 5, salt_per_100g: 0.1,
});
const stored = [ing('r', 'Reis', 130), ing('h', 'Hähnchenbrust', 110), ing('b', 'Brokkoli', 34)];
const zero = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, saltG: 0 };

test('goal is a part of what is missing; reached nutrients are reported as over', () => {
  const g = mealGoal({ ...zero, saltG: 7 }, targets);
  assert.deepStrictEqual(g.over, ['saltG']);
  assert.strictEqual(g.goal.calories, 800);
});

test('limit/boost directions; estimated ingredients only when too few precise ones exist', () => {
  const g = mealGoal({ calories: 1000, proteinG: 20, carbsG: 220, fatG: 50, saltG: 5 }, targets);
  assert.deepStrictEqual(g.limit.sort(), ['carbsG', 'saltG'].sort());
  assert.deepStrictEqual(g.boost, ['proteinG']);
  const est = { ...ing('e', 'Geschätzt', 100), accuracy: 'estimated' };
  assert.deepStrictEqual(usableIngredients([...stored, est]).length, 4, 'few precise: keep all');
  const many = Array.from({ length: 6 }, (_, i) => ing(`p${i}`, `P${i}`, 100));
  assert.ok(!usableIngredients([...many, est]).includes(est));
});

test('resolveDish maps names, drops unknown ones and scales towards the calorie goal', () => {
  const goal = { calories: 600, proteinG: 30, carbsG: 60, fatG: 15, saltG: 1 };
  const d = resolveDish({ name: 'Hähnchen mit Reis', items: [
    { name: 'hähnchenbrust', quantityG: 150 }, { name: 'Reis', quantityG: 150 }, { name: 'Gyros', quantityG: 100 }] }, stored, goal);
  assert.deepStrictEqual(d.items.map((i) => i.name), ['Hähnchenbrust', 'Reis']);
  assert.ok(d.total.calories > 450 && d.total.calories < 750, `kcal ${d.total.calories}`);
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
      if (/EIN schnelles/.test(p.messages[0].content)) {
        return reply(res, { name: 'Salami-Reis', prep: 'Reis kochen, Salami dazu.', items: [{ name: 'Reis', quantity_g: 200 }, { name: 'Gyros', quantity_g: 50 }, { name: 'Salami', quantity_g: 30 }] });
      }
      if (/Kochen\/Garen ändert/.test(p.messages[0].content)) return reply(res, { cooked_g_per_100g_raw: 250 });
      if (/extrahierst/.test(p.messages[0].content)) return reply(res, { items: [{ name: 'Mais', quantity_g: 400, estimated: false, unit: 'Dose', count: 1 }] });
      if (/Ballaststoffgehalt/.test(p.messages[0].content)) return reply(res, { fiber: 2.5 });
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

test('POST /api/suggest/meal: LLM dish from stored ingredients only, avoid and over are sent', async () => {
  chatCalls = [];
  const empty = await post('/api/suggest/meal', { date: '2026-01-05' });
  assert.strictEqual(empty.status, 409);
  await seed();
  const res = await post('/api/suggest/meal', { date: '2026-01-05', avoid: ['Hähnchen-Pfanne'] });
  assert.strictEqual(res.status, 200);
  const s = await res.json();
  assert.strictEqual(s.name, 'Salami-Reis');
  assert.strictEqual(s.prep, 'Reis kochen, Salami dazu.');
  assert.match(chatCalls[0].messages[1].content, /Mehr davon/);
  assert.strictEqual(s.consumed.calories, 710);
  assert.deepStrictEqual(s.items.map((i) => i.name).sort(), ['Reis', 'Salami']);
  assert.ok(s.items.every((i) => i.ingredientId && i.quantityG > 0));
  assert.ok(chatCalls[0].messages[1].content.includes('Hähnchen-Pfanne'));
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
  const data = chatCalls[0].messages[1].content;
  assert.ok(data.includes('Salami'));
  assert.match(data, /Durchschnitt pro Tag/);
  assert.match(data, /Erhaltungsbedarf/);
  assert.match(data, /Anteil \d+ % kcal/);
  assert.match(data, /Salz: [\d.]+ g \(höchstens 6\) -> im Zielbereich/);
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

test('"Was war los?": needs two weights, only when not lost; analyses meals since the last measurement', async () => {
  const run = (body) => post('/api/optimize', { kind: 'weight', ...body });
  assert.strictEqual((await run({})).status, 409);
  for (const kg of [100, 99]) await post('/api/weights', { weightKg: kg });
  assert.strictEqual((await run({})).status, 409, 'weight dropped');
  const w = await post('/api/weights', { weightKg: 99.5 });
  assert.strictEqual(w.status, 201);
  chatCalls = [];
  const { jobId } = await (await run({ prompt: 'Ich war immer unter den Kalorien' })).json();
  let job;
  for (let i = 0; i < 100; i += 1) {
    job = await (await fetch(`${base}/api/optimize/${jobId}`)).json();
    if (job.status !== 'pending') break;
    await sleep(100);
  }
  const today = new Date().toISOString().slice(0, 10);
  const ings = await (await fetch(`${base}/api/ingredients`)).json();
  await post('/api/meals', { date: today, text: 'Reis', items: [{ ingredientId: ings[0].id, quantityG: 100 }] });
  const second = await (await run({ prompt: 'Ich war immer unter den Kalorien' })).json();
  for (let i = 0; i < 100; i += 1) {
    job = await (await fetch(`${base}/api/optimize/${second.jobId}`)).json();
    if (job.status !== 'pending') break;
    await sleep(100);
  }
  assert.strictEqual(job.status, 'done', JSON.stringify(job));
  const data = chatCalls[0].messages[1].content;
  assert.match(data, /99 kg am .* jetzt 99.5 kg/);
  assert.match(data, /Ich war immer unter den Kalorien/);
  assert.ok(/Ursachen/.test(chatCalls[0].messages[0].content));
});

test('ingredient tags: accuracy follows the source, re-capture updates it, kind/accuracy editable and filterable', async () => {
  const n = { caloriesPer100g: 100, proteinPer100g: 1, carbsPer100g: 1, fatPer100g: 1, saltPer100g: 1 };
  const web = await (await post('/api/ingredients', { name: 'Tagtest', source: 'web', ...n })).json();
  assert.deepStrictEqual([web.kind, web.accuracy], ['ingredient', 'estimated']);
  const manual = await (await post('/api/ingredients', { name: 'Tagtest', source: 'manual', ...n })).json();
  assert.strictEqual(manual.id, web.id);
  assert.strictEqual(manual.accuracy, 'precise');
  const put = await fetch(`${base}/api/ingredients/${web.id}`, {
    method: 'PUT', headers: json, body: JSON.stringify({ name: 'Tagtest', ...n, kind: 'dish', accuracy: 'estimated' }) });
  const edited = await put.json();
  assert.deepStrictEqual([edited.kind, edited.accuracy], ['dish', 'estimated']);
  const list = await (await fetch(`${base}/api/ingredients?kind=dish&accuracy=estimated`)).json();
  assert.ok(list.some((i) => i.id === web.id));
  const none = await (await fetch(`${base}/api/ingredients?kind=ingredient&accuracy=estimated&q=Tagtest`)).json();
  assert.strictEqual(none.length, 0);
});

test('cooked/raw: factor is searched online once, stored, and the quantity converted to the stored state', async () => {
  const n = { caloriesPer100g: 350, proteinPer100g: 12, carbsPer100g: 70, fatPer100g: 1.5, saltPer100g: 0 };
  const noodles = await (await post('/api/ingredients', { name: 'Nudeln', source: 'manual', ...n })).json();
  assert.strictEqual(noodles.nutritionState, 'raw');
  chatCalls = [];
  const meal = async () => (await post('/api/meals', { date: '2026-02-01', text: '500 g gekochte Nudeln',
    items: [{ ingredientId: noodles.id, quantityG: 500, state: 'cooked' }] })).json();
  const m1 = await meal();
  assert.strictEqual(m1.items[0].calories, 700); // 500 g cooked = 200 g raw
  assert.match(m1.items[0].note, /500 g gekocht ≈ 200 g ungekocht/);
  assert.strictEqual(chatCalls.length, 1);
  await meal();
  assert.strictEqual(chatCalls.length, 1);
  const same = await (await post('/api/meals', { date: '2026-02-01', text: 'x', items: [{ ingredientId: noodles.id, quantityG: 100, state: 'raw' }] })).json();
  assert.strictEqual(same.items[0].note, null);
  const put = await fetch(`${base}/api/ingredients/${noodles.id}`, { method: 'PUT', headers: json,
    body: JSON.stringify({ name: 'Nudeln', ...n, nutritionState: 'cooked' }) });
  assert.strictEqual((await put.json()).nutritionState, 'cooked');
});

test('personal unit weights: a correction teaches "eine Dose" and the next parse uses it', async () => {
  const n = { caloriesPer100g: 80, proteinPer100g: 3, carbsPer100g: 14, fatPer100g: 1, saltPer100g: 0.5 };
  const mais = await (await post('/api/ingredients', { name: 'Mais', source: 'manual', ...n })).json();
  const parse = async () => (await (await post('/api/meals/parse', { text: 'eine Dose Mais' })).json()).items[0];
  const first = await parse();
  assert.deepStrictEqual([first.quantityG, first.unit, first.count, first.unitNote], [400, 'Dose', 1, null]);
  const meal = await (await post('/api/meals', { date: '2026-03-01', text: 'eine Dose Mais',
    items: [{ ingredientId: mais.id, quantityG: 400, unit: 'Dose', unitCount: 1 }] })).json();
  assert.strictEqual(meal.items[0].unit, 'Dose');
  const put = await fetch(`${base}/api/meals/${meal.id}/items/${meal.items[0].id}`, { method: 'PUT', headers: json, body: JSON.stringify({ quantityG: 240 }) });
  assert.strictEqual(put.status, 200);
  const second = await parse();
  assert.strictEqual(second.quantityG, 240);
  assert.match(second.unitNote, /240 g/);
  assert.strictEqual(second.estimated, true);
});

test('fibre: optional per ingredient, estimated online, set separately', async () => {
  const n = { caloriesPer100g: 50, proteinPer100g: 1, carbsPer100g: 10, fatPer100g: 0, saltPer100g: 0 };
  const ing = await (await post('/api/ingredients', { name: 'Fasertest', source: 'manual', ...n })).json();
  assert.strictEqual(ing.fiberPer100g, null);
  const est = await (await post(`/api/ingredients/${ing.id}/estimate-fiber`, {})).json();
  assert.strictEqual(est.fiberPer100g, 2.5);
  const put = await fetch(`${base}/api/ingredients/${ing.id}/fiber`, { method: 'PUT', headers: json, body: JSON.stringify({ fiberPer100g: 2.5 }) });
  assert.strictEqual((await put.json()).fiberPer100g, 2.5);
  const keep = await (await fetch(`${base}/api/ingredients/${ing.id}`, { method: 'PUT', headers: json, body: JSON.stringify({ name: 'Fasertest', ...n }) })).json();
  assert.strictEqual(keep.fiberPer100g, 2.5);
  assert.strictEqual((await fetch(`${base}/api/ingredients/${ing.id}/fiber`, { method: 'PUT', headers: json, body: JSON.stringify({ fiberPer100g: -1 }) })).status, 400);
});

test('users: own weights, profile, targets (with history) and meals; ingredients are shared', async () => {
  const created = await (await post('/api/users', { name: 'Anna' })).json();
  assert.ok(created.id);
  assert.strictEqual((await post('/api/users', { name: 'anna' })).status, 409);
  const as = (id) => ({ 'content-type': 'application/json', 'x-user-id': id });
  const w = await fetch(`${base}/api/weights`, { method: 'POST', headers: as(created.id), body: JSON.stringify({ weightKg: 70 }) });
  assert.strictEqual(w.status, 201);
  assert.deepStrictEqual((await (await fetch(`${base}/api/weights`, { headers: as(created.id) })).json()).map((x) => x.weightKg), [70]);
  const mine = await (await fetch(`${base}/api/weights`)).json();
  assert.ok(!mine.some((x) => x.weightKg === 70));
  assert.strictEqual((await (await fetch(`${base}/api/profile`, { headers: as(created.id) })).json()).currentWeightKg, 70);
  const t = await (await fetch(`${base}/api/targets`, { headers: as(created.id) })).json();
  t.ideal.calories = 1800; t.max.calories = 2200;
  assert.strictEqual((await fetch(`${base}/api/targets`, { method: 'PUT', headers: as(created.id), body: JSON.stringify(t) })).status, 200);
  assert.strictEqual((await (await fetch(`${base}/api/targets`)).json()).ideal.calories, 2000);
  const hist = await (await fetch(`${base}/api/targets/history`, { headers: as(created.id) })).json();
  assert.strictEqual(hist.at(-1).targets.ideal.calories, 1800);
  const needs = await (await fetch(`${base}/api/profile/needs`, { headers: as(created.id) })).json();
  assert.ok(needs.proposed.min.calories <= needs.proposed.ideal.calories && needs.proposed.ideal.calories <= needs.proposed.max.calories);
  const ing = await (await post('/api/ingredients', { name: 'Gemeinsam', source: 'manual', caloriesPer100g: 100, proteinPer100g: 1, carbsPer100g: 1, fatPer100g: 1, saltPer100g: 0 })).json();
  const m = await fetch(`${base}/api/meals`, { method: 'POST', headers: as(created.id), body: JSON.stringify({ date: '2026-04-01', text: 'x', items: [{ ingredientId: ing.id, quantityG: 100 }] }) });
  assert.strictEqual(m.status, 201);
  assert.strictEqual((await (await fetch(`${base}/api/meals?date=2026-04-01`, { headers: as(created.id) })).json()).length, 1);
  assert.strictEqual((await (await fetch(`${base}/api/meals?date=2026-04-01`)).json()).length, 0);
});

test('preview computes nutrition without saving', async () => {
  const ing = await (await post('/api/ingredients', { name: 'Vorschau', source: 'manual', caloriesPer100g: 200, proteinPer100g: 10, carbsPer100g: 5, fatPer100g: 1, saltPer100g: 0.5 })).json();
  const r = await (await post('/api/meals/preview', { date: '2026-05-05', items: [{ ingredientId: ing.id, quantityG: 50 }, { name: 'Unbekannt', quantityG: 10 }] })).json();
  assert.strictEqual(r.total.calories, 100);
  assert.strictEqual(r.items[1].known, false);
  assert.strictEqual(r.day.calories, 0);
  assert.strictEqual((await (await fetch(`${base}/api/meals?date=2026-05-05`)).json()).length, 0);
});
