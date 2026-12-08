// Plate photo analysis against a mock Ollama (node --test). The real-model check
// is test/plate.live.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const IMAGE = 'A'.repeat(300);
let ollama, server, base, dir, chatCalls, chatHandler;

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (url, body) =>
  fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function waitDone(jobId, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const job = await (await fetch(`${base}/api/plate/estimate/${jobId}`)).json();
    if (job.status !== 'pending') return job;
    await sleep(100);
  }
  throw new Error('job did not finish');
}

before(async () => {
  ollama = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      if (req.url !== '/api/chat') return res.end('{"models":[]}');
      const payload = JSON.parse(body);
      chatCalls.push(payload);
      await chatHandler(payload, res);
    });
  });
  const ollamaPort = await listen(ollama);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plate-test-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  server = spawn('node', [path.join(__dirname, '..', 'src', 'index.js')], {
    env: {
      ...process.env, PORT: String(port), HTTPS_PORT: String(port + 1), DB_PATH: path.join(dir, 'test.db'),
      OLLAMA_URL: `http://127.0.0.1:${ollamaPort}`, OLLAMA_VISION_MODEL: 'vision-test',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i += 1) {
    try { await fetch(`${base}/api/profile`); break; } catch { await sleep(200); }
  }
});

after(() => {
  server?.kill();
  ollama?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const reply = (items) => (_p, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ message: { content: JSON.stringify({ items }) } }));
};

test('profile: handCm has a default and is validated', async () => {
  const p = await (await fetch(`${base}/api/profile`)).json();
  assert.strictEqual(p.handCm, 19);
  const bad = await fetch(`${base}/api/profile`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...p, handCm: 40 }),
  });
  assert.strictEqual(bad.status, 400);
  const ok = await fetch(`${base}/api/profile`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...p, handCm: 20.5 }),
  });
  assert.strictEqual((await ok.json()).handCm, 20.5);
});

test('estimate returns immediately as a job and ends up with the items', async () => {
  chatCalls = [];
  chatHandler = async (p, res) => {
    await sleep(1500); // slow model: the POST must not wait for it
    reply([{ name: 'Schnitzel', quantity_g: 200, given: true }, { name: 'Möhren', quantity_g: 90 }])(p, res);
  };
  const started = Date.now();
  const res = await post('/api/plate/estimate', { image: IMAGE, hint: 'Schnitzel 200 g und Möhren' });
  assert.strictEqual(res.status, 202);
  assert.ok(Date.now() - started < 1000, 'POST returned before the model answered');
  const { jobId } = await res.json();
  const pending = await (await fetch(`${base}/api/plate/estimate/${jobId}`)).json();
  assert.strictEqual(pending.status, 'pending');

  const job = await waitDone(jobId);
  assert.strictEqual(job.status, 'done');
  assert.deepStrictEqual(job.items.map((i) => [i.name, i.quantityG, i.given]), [['Schnitzel', 200, true], ['Möhren', 90, false]]);

  const sent = chatCalls[0];
  assert.strictEqual(sent.model, 'vision-test');
  assert.deepStrictEqual(sent.messages[1].images, [IMAGE]);
  assert.match(sent.messages[1].content, /20\.5 cm/); // hand length from the profile
  assert.match(sent.messages[1].content, /Schnitzel 200 g und Möhren/);
});

test('model failure is reported with the real reason, not a generic error', async () => {
  chatHandler = (_p, res) => { res.statusCode = 404; res.end('model not found'); };
  const { jobId } = await (await post('/api/plate/estimate', { image: IMAGE })).json();
  const job = await waitDone(jobId);
  assert.strictEqual(job.status, 'error');
  assert.match(job.error, /nicht installiert/);
});

test('unusable model answer is an error with a readable message', async () => {
  chatHandler = (_p, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ message: { content: 'kein json' } })); };
  const { jobId } = await (await post('/api/plate/estimate', { image: IMAGE })).json();
  const job = await waitDone(jobId);
  assert.strictEqual(job.status, 'error');
  assert.match(job.error, /JSON/);
});

test('missing image and unknown job', async () => {
  assert.strictEqual((await post('/api/plate/estimate', { image: '' })).status, 400);
  assert.strictEqual((await fetch(`${base}/api/plate/estimate/nope`)).status, 404);
});

test('status: a refused connection means the PC is up but the helper is missing', async () => {
  const cfg = await fetch(`${base}/api/ollama-config`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'http://127.0.0.1:1', launcherUrl: 'http://127.0.0.1:2' }),
  });
  assert.strictEqual(cfg.status, 200);
  const st = await (await fetch(`${base}/api/ollama-status`)).json();
  assert.strictEqual(st.state, 'helper_missing');
  assert.match(st.details.join(' '), /ECONNREFUSED/);
});
