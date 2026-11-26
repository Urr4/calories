const express = require('express');
const ollama = require('../ollama');

const router = express.Router();

router.get('/', (req, res) => res.json({ url: ollama.getOllamaUrl() }));

router.put('/', (req, res) => {
  const url = String(req.body.url ?? '').trim();
  let valid = false;
  try {
    valid = ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    /* invalid URL */
  }
  if (!valid) {
    return res.status(400).json({ error: 'Bitte eine gültige http(s)-URL angeben.' });
  }
  ollama.setOllamaUrl(url);
  res.json({ url: ollama.getOllamaUrl() });
});

module.exports = router;
