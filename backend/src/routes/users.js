const express = require('express');
const db = require('../db');

const router = express.Router();

const toApi = (u) => ({ id: u.id, name: u.name });

router.get('/', (req, res) => {
  res.json({ users: db.all('SELECT id, name FROM users ORDER BY created_at, rowid').map(toApi), currentId: req.userId });
});

router.post('/', (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Name erforderlich' });
  if (db.get('SELECT 1 AS x FROM users WHERE lower(name) = lower(?)', [name])) {
    return res.status(409).json({ error: 'Diesen Nutzer gibt es schon' });
  }
  const id = db.newId();
  db.run('INSERT INTO users (id, name) VALUES (?, ?)', [id, name]);
  res.status(201).json(toApi(db.get('SELECT id, name FROM users WHERE id = ?', [id])));
});

router.put('/:id', (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: 'Name erforderlich' });
  if (!db.get('SELECT 1 AS x FROM users WHERE id = ?', [req.params.id])) return res.status(404).json({ error: 'Nutzer nicht gefunden' });
  db.run('UPDATE users SET name = ? WHERE id = ?', [name, req.params.id]);
  res.json({ id: req.params.id, name });
});

module.exports = router;
