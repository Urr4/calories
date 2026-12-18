const express = require('express');
const ollama = require('../ollama');

const router = express.Router();

const isHttpUrl = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

function readConfig() {
  return { url: ollama.getOllamaUrl() };
}

router.get('/', (req, res) => res.json(readConfig()));

router.put('/', (req, res) => {
  const b = req.body ?? {};
  const url = String(b.url ?? '').trim();
  if (!isHttpUrl(url)) {
    return res.status(400).json({ error: 'Bitte eine gültige http(s)-URL angeben.' });
  }
  ollama.setOllamaUrl(url);
  res.json(readConfig());
});

module.exports = router;
