const express = require('express');
const { default: fetch } = require('node-fetch');
const ollama = require('../ollama');
const { parseMac, sendMagicPacket } = require('../wol');

const router = express.Router();

const PROBE_TIMEOUT_MS = 2500;

async function probe(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return res;
  } catch {
    return null;
  }
}

// Like probe, but tells why it failed: a refused connection means the PC is up
// (it answered, nobody listens), a timeout looks like an off PC or a firewall.
async function check(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return { ok: res.ok, hostUp: true, detail: res.ok ? 'ok' : `HTTP ${res.status}` };
  } catch (err) {
    const code = err.code || err.cause?.code || err.name;
    const hostUp = code === 'ECONNREFUSED' || code === 'ECONNRESET';
    return { ok: false, hostUp, detail: code === 'TimeoutError' || code === 'AbortError' ? 'Zeitüberschreitung' : String(code) };
  }
}

// online: Ollama answers; ollama_stopped: PC is up (start helper answers) but
// Ollama is not; helper_missing: the PC answers (connection refused) but the
// start helper does not; pc_off: nothing answers.
async function readState() {
  const w = ollama.getWakeSettings();
  const ollamaUrl = ollama.getOllamaUrl();
  const helperUrl = w.launcherUrl.replace(/\/$/, '');
  const [tags, helper] = await Promise.all([check(`${ollamaUrl}/api/tags`), check(`${helperUrl}/status`)]);
  let state = 'pc_off';
  if (tags.ok) state = 'online';
  else if (helper.ok) state = 'ollama_stopped';
  else if (tags.hostUp || helper.hostUp) state = 'helper_missing';
  return {
    state,
    wakeConfigured: !!parseMac(w.mac),
    launcherConfigured: !!w.launcherToken,
    details: [`Ollama ${ollamaUrl}: ${tags.detail}`, `Start-Helfer ${helperUrl}: ${helper.detail}`],
  };
}

router.get('/', async (req, res) => res.json(await readState()));

// Starts Ollama on the PC through the small helper running there.
router.post('/start', async (req, res) => {
  const w = ollama.getWakeSettings();
  if (!w.launcherToken) return res.status(400).json({ error: 'Start-Helfer-Token ist nicht konfiguriert.' });
  const r = await probe(`${w.launcherUrl.replace(/\/$/, '')}/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${w.launcherToken}` },
  });
  if (!r) return res.status(502).json({ error: 'Start-Helfer auf dem PC nicht erreichbar.' });
  if (r.status === 401 || r.status === 403) return res.status(502).json({ error: 'Start-Helfer lehnt das Token ab.' });
  if (!r.ok) return res.status(502).json({ error: `Start-Helfer antwortete mit HTTP ${r.status}.` });
  res.status(202).json({ ok: true });
});

// Stops Ollama on the PC (frees RAM/VRAM, e.g. for gaming).
router.post('/stop', async (req, res) => {
  const w = ollama.getWakeSettings();
  if (!w.launcherToken) return res.status(400).json({ error: 'Start-Helfer-Token ist nicht konfiguriert.' });
  const r = await probe(`${w.launcherUrl.replace(/\/$/, '')}/stop`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${w.launcherToken}` },
  });
  if (!r) return res.status(502).json({ error: 'Start-Helfer auf dem PC nicht erreichbar.' });
  if (r.status === 401 || r.status === 403) return res.status(502).json({ error: 'Start-Helfer lehnt das Token ab.' });
  if (r.status === 404) return res.status(502).json({ error: 'Start-Helfer kennt /stop nicht: install-ollama-launcher.ps1 neu ausführen.' });
  if (!r.ok) return res.status(502).json({ error: `Start-Helfer antwortete mit HTTP ${r.status}.` });
  res.status(202).json({ ok: true });
});

// Wakes the PC with a Wake-on-LAN magic packet.
router.post('/wake', async (req, res) => {
  const w = ollama.getWakeSettings();
  if (!parseMac(w.mac)) return res.status(400).json({ error: 'MAC-Adresse des PCs ist nicht konfiguriert.' });
  try {
    await sendMagicPacket(w.mac, w.broadcast || '255.255.255.255');
    console.log(`[wol] magic packet sent to ${w.mac} via ${w.broadcast}`);
    res.status(202).json({ ok: true });
  } catch (err) {
    console.error(`[wol] sending failed: ${err.message}`);
    res.status(502).json({ error: `Magic Packet konnte nicht gesendet werden: ${err.message}` });
  }
});

module.exports = router;
