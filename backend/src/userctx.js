// Per-user settings and the request middleware that picks the active user (header X-User-Id).
const db = require('./db');

function middleware(req, res, next) {
  const id = String(req.get('x-user-id') ?? '');
  const user = (id && db.get('SELECT id FROM users WHERE id = ?', [id])) || db.get('SELECT id FROM users ORDER BY created_at, rowid LIMIT 1');
  req.userId = user ? user.id : db.DEFAULT_USER;
  next();
}

function getSettings(userId) {
  return new Map(db.all('SELECT key, value FROM user_settings WHERE user_id = ?', [userId]).map((r) => [r.key, r.value]));
}

function setSetting(userId, key, value) {
  db.run(
    `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`,
    [userId, key, String(value)]
  );
}

const currentWeight = (userId) =>
  db.get('SELECT weight_kg FROM weights WHERE user_id = ? ORDER BY entry_date DESC, created_at DESC, rowid DESC LIMIT 1', [userId])?.weight_kg ?? null;

module.exports = { middleware, getSettings, setSetting, currentWeight };
