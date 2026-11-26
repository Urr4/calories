const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

let _db = null;
let _dbPath = null;

function saveDb() {
  const data = _db.export();
  const tmp = _dbPath + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(data));
  fs.renameSync(tmp, _dbPath);
}

function migrate() {
  // The app was rewritten around free-text meals; drop the legacy tables.
  _db.exec(`
    DROP TABLE IF EXISTS log_entries;
    DROP TABLE IF EXISTS meal_ingredients;
    DROP TABLE IF EXISTS person_targets;
    DROP TABLE IF EXISTS persons;
  `);
  const mealCols = all('PRAGMA table_info(meals)').map((c) => c.name);
  if (mealCols.length && !mealCols.includes('entry_date')) {
    _db.exec('DROP TABLE meals; DROP TABLE foods;');
  }

  _db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS text_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- The stored decision which Open Food Facts product an ingredient name
    -- refers to. name_key is the normalized (lower-case) name.
    CREATE TABLE IF NOT EXISTS ingredients (
      id                TEXT PRIMARY KEY,
      name_key          TEXT NOT NULL UNIQUE,
      name              TEXT NOT NULL,
      barcode           TEXT NOT NULL,
      product_name      TEXT,
      calories_per_100g REAL NOT NULL DEFAULT 0,
      salt_per_100g     REAL NOT NULL DEFAULT 0,
      protein_per_100g  REAL NOT NULL DEFAULT 0,
      carbs_per_100g    REAL NOT NULL DEFAULT 0,
      fat_per_100g      REAL NOT NULL DEFAULT 0,
      created_at        TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meals (
      id         TEXT PRIMARY KEY,
      entry_date TEXT NOT NULL,
      text       TEXT NOT NULL,
      calories   REAL NOT NULL DEFAULT 0,
      salt_g     REAL NOT NULL DEFAULT 0,
      protein_g  REAL NOT NULL DEFAULT 0,
      carbs_g    REAL NOT NULL DEFAULT 0,
      fat_g      REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meal_items (
      id            TEXT PRIMARY KEY,
      meal_id       TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
      ingredient_id TEXT REFERENCES ingredients(id) ON DELETE SET NULL,
      name          TEXT NOT NULL,
      quantity_g    REAL NOT NULL DEFAULT 0,
      calories      REAL NOT NULL DEFAULT 0,
      salt_g        REAL NOT NULL DEFAULT 0,
      protein_g     REAL NOT NULL DEFAULT 0,
      carbs_g       REAL NOT NULL DEFAULT 0,
      fat_g         REAL NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_meals_date ON meals(entry_date);
    CREATE INDEX IF NOT EXISTS idx_meal_items_meal ON meal_items(meal_id);

    -- Single-row table holding the Open Food Facts account used to make
    -- authenticated requests to the API (username/password entered on the
    -- config page, plus the session cookie obtained from the initial login
    -- request and a per-installation app_uuid sent with every request).
    CREATE TABLE IF NOT EXISTS off_config (
      id              TEXT PRIMARY KEY DEFAULT 'default',
      username        TEXT,
      password        TEXT,
      app_uuid        TEXT,
      session_cookie  TEXT,
      authenticated_at TEXT,
      updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  saveDb();
}

async function initDb(dbPath) {
  _dbPath = dbPath;
  const SQL = await initSqlJs();

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    _db = new SQL.Database(fileBuffer);
  } else {
    _db = new SQL.Database();
  }

  migrate();
  return _db;
}

function getDb() {
  if (!_db) throw new Error('Database not initialized. Call initDb() first.');
  return _db;
}

// Runs a query and returns rows as an array of plain objects.
function all(sql, params = []) {
  const stmt = _db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows[0] || null;
}

// Runs an INSERT/UPDATE/DELETE statement and persists the DB to disk.
function run(sql, params = []) {
  _db.run(sql, params);
  saveDb();
}

function newId() {
  return uuidv4();
}

module.exports = { initDb, getDb, all, get, run, newId, saveDb };
