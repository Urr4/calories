const express = require('express');
const ollama = require('../ollama');
const { parseMac } = require('../wol');

const router = express.Router();

const isHttpUrl = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

// The launcher token is never sent back, only whether one is set.
function readConfig() {
  const w = ollama.getWakeSettings();
  return {
    url: ollama.getOllamaUrl(),
    mac: w.mac,
    broadcast: w.broadcast,
    launcherUrl: w.launcherUrl,
    tokenSet: !!w.launcherToken,
  };
}

router.get('/', (req, res) => res.json(readConfig()));

router.put('/', (req, res) => {
  const b = req.body ?? {};
  const url = String(b.url ?? '').trim();
  if (!isHttpUrl(url)) {
    return res.status(400).json({ error: 'Bitte eine gültige http(s)-URL angeben.' });
  }
  const mac = String(b.mac ?? '').trim();
  if (mac && !parseMac(mac)) {
    return res.status(400).json({ error: 'Ungültige MAC-Adresse (Format AA:BB:CC:DD:EE:FF).' });
  }
  const broadcast = String(b.broadcast ?? '').trim();
  if (broadcast && !/^\d{1,3}(\.\d{1,3}){3}$/.test(broadcast)) {
    return res.status(400).json({ error: 'Ungültige Broadcast-Adresse.' });
  }
  const launcherUrl = String(b.launcherUrl ?? '').trim();
  if (launcherUrl && !isHttpUrl(launcherUrl)) {
    return res.status(400).json({ error: 'Bitte eine gültige http(s)-URL für den Start-Helfer angeben.' });
  }
  ollama.setOllamaUrl(url);
  const wake = {
    mac: mac.toUpperCase().replace(/-/g, ':'),
    broadcast: broadcast || '255.255.255.255',
    launcherUrl,
  };
  // Empty token = keep the stored one; clearToken removes it.
  if (typeof b.launcherToken === 'string' && b.launcherToken.trim()) wake.launcherToken = b.launcherToken.trim();
  if (b.clearToken === true) wake.launcherToken = '';
  ollama.setWakeSettings(wake);
  res.json(readConfig());
});

module.exports = router;
