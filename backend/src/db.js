const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

let _db = null;
let _dbPath = null;

// Writing the whole database to (NFS) disk is slow and used to block the server
// after every single statement, so entering several ingredients in a row made the
// app hang. Writes are now coalesced: one export shortly after the last change.
const SAVE_DELAY_MS = 400;
let _saveTimer = null;

function writeDbNow() {
  if (!_db || !_dbPath) return;
  const tmp = _dbPath + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(_db.export()));
  fs.renameSync(tmp, _dbPath);
}

function flushDb() {
  if (_saveTimer) {
    clearTimeout(_saveTimer);
    _saveTimer = null;
  }
  writeDbNow();
}

function saveDb() {
  if (_saveTimer) return;
  _saveTimer = setTimeout(() => {
    _saveTimer = null;
    try {
      writeDbNow();
    } catch (err) {
      console.error(`DB speichern fehlgeschlagen: ${err.message}`);
    }
  }, SAVE_DELAY_MS);
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => {
    try { flushDb(); } finally { process.exit(0); }
  });
}
process.on('exit', () => { try { if (_saveTimer) flushDb(); } catch { /* nothing left to do */ } });

// The stored decision which source (Open Food Facts, USDA, manual entry) an
// ingredient name refers to. name_key is the normalized (lower-case) name.
function createIngredientsTable(table = 'ingredients') {
  _db.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
      id                TEXT PRIMARY KEY,
      name_key          TEXT NOT NULL UNIQUE,
      name              TEXT NOT NULL,
      barcode           TEXT,
      product_name      TEXT,
      calories_per_100g REAL NOT NULL DEFAULT 0,
      salt_per_100g     REAL NOT NULL DEFAULT 0,
      protein_per_100g  REAL NOT NULL DEFAULT 0,
      carbs_per_100g    REAL NOT NULL DEFAULT 0,
      fat_per_100g      REAL NOT NULL DEFAULT 0,
      created_at        TEXT NOT NULL DEFAULT (datetime('now')),
      source            TEXT NOT NULL DEFAULT 'openfoodfacts',
      source_id         TEXT,
      kind              TEXT NOT NULL DEFAULT 'ingredient',
      accuracy          TEXT NOT NULL DEFAULT 'precise',
      nutrition_state   TEXT NOT NULL DEFAULT 'raw'
    );
  `);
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

  // Ingredients used to require a barcode; they can now also come from USDA or
  // be entered by hand, so rebuild the table with a nullable barcode + source.
  const ingCols = all('PRAGMA table_info(ingredients)').map((c) => c.name);
  if (ingCols.length && !ingCols.includes('source')) {
    // Copy into a new table and rename it afterwards, so FKs in meal_items keep
    // pointing at "ingredients".
    createIngredientsTable('ingredients_new');
    _db.exec(`
      INSERT INTO ingredients_new (id, name_key, name, barcode, product_name, calories_per_100g,
        salt_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, created_at, source, source_id)
      SELECT id, name_key, name, barcode, product_name, calories_per_100g, salt_per_100g,
        protein_per_100g, carbs_per_100g, fat_per_100g, created_at, 'openfoodfacts', barcode
      FROM ingredients;
      DROP TABLE ingredients;
      ALTER TABLE ingredients_new RENAME TO ingredients;
    `);
  }

  if (mealCols.length && !mealCols.includes('portion')) {
    _db.exec('ALTER TABLE meals ADD COLUMN portion REAL NOT NULL DEFAULT 1');
  }

  const itemCols = all('PRAGMA table_info(meal_items)').map((c) => c.name);
  if (itemCols.length && !itemCols.includes('unit')) {
    _db.exec('ALTER TABLE meal_items ADD COLUMN unit TEXT');
    _db.exec('ALTER TABLE meal_items ADD COLUMN unit_count REAL');
  }
  if (itemCols.length && !itemCols.includes('note')) {
    _db.exec('ALTER TABLE meal_items ADD COLUMN note TEXT');
  }
  if (itemCols.length && !itemCols.includes('estimated')) {
    _db.exec('ALTER TABLE meal_items ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0');
  }

  createIngredientsTable();

  // 'dish' = a finished meal with its own nutrition values (e.g. a restaurant
  // "Schnitzel mit Pommes"), as opposed to a plain ingredient.
  if (!all('PRAGMA table_info(ingredients)').some((c) => c.name === 'kind')) {
    _db.exec(`ALTER TABLE ingredients ADD COLUMN kind TEXT NOT NULL DEFAULT 'ingredient'`);
  }
  // 'precise' = scanned or entered by hand, 'estimated' = estimated online. Existing rows count as precise.
  if (!all('PRAGMA table_info(ingredients)').some((c) => c.name === 'accuracy')) {
    _db.exec(`ALTER TABLE ingredients ADD COLUMN accuracy TEXT NOT NULL DEFAULT 'precise'`);
  }
  // Which state the per-100g values describe: 'raw' (uncooked/dry, as on the package) or 'cooked'.
  if (!all('PRAGMA table_info(ingredients)').some((c) => c.name === 'nutrition_state')) {
    _db.exec(`ALTER TABLE ingredients ADD COLUMN nutrition_state TEXT NOT NULL DEFAULT 'raw'`);
  }
  if (mealCols.length && !mealCols.includes('kind')) {
    _db.exec(`ALTER TABLE meals ADD COLUMN kind TEXT NOT NULL DEFAULT 'ingredients'`);
  }

  _db.exec(`
    -- Weight of 100 g uncooked food after cooking (e.g. pasta 220), searched online once and reused.
    CREATE TABLE IF NOT EXISTS cooking_factors (
      key        TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      factor     REAL NOT NULL,
      source_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Several users share ingredients/dishes; meals, weights, profile and targets are per user.
    CREATE TABLE IF NOT EXISTS users (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT NOT NULL,
      key     TEXT NOT NULL,
      value   TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );

    -- Every change of the targets (min/ideal/max per nutrient as JSON), for the history chart.
    CREATE TABLE IF NOT EXISTS target_history (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      data       TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS text_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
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
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      portion    REAL NOT NULL DEFAULT 1,
      kind       TEXT NOT NULL DEFAULT 'ingredients'
    );

    -- Plate photo estimates and what the user corrected afterwards; the
    -- corrections feed back into later estimates (see routes/plate.js).
    CREATE TABLE IF NOT EXISTS plate_estimates (
      id         TEXT PRIMARY KEY,
      plate_cm   REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed   INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS plate_estimate_items (
      id            TEXT PRIMARY KEY,
      estimate_id   TEXT NOT NULL REFERENCES plate_estimates(id) ON DELETE CASCADE,
      orig_name     TEXT,
      orig_name_key TEXT,
      estimated_g   REAL,
      final_name    TEXT,
      final_g       REAL
    );
    CREATE INDEX IF NOT EXISTS idx_plate_items_key ON plate_estimate_items(orig_name_key);

    CREATE TABLE IF NOT EXISTS weights (
      id         TEXT PRIMARY KEY,
      entry_date TEXT NOT NULL,
      weight_kg  REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_weights_date ON weights(entry_date);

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
      fat_g         REAL NOT NULL DEFAULT 0,
      estimated     INTEGER NOT NULL DEFAULT 0,
      note          TEXT,
      unit          TEXT,
      unit_count    REAL
    );

    CREATE TABLE IF NOT EXISTS unit_samples (
      id             TEXT PRIMARY KEY,
      unit           TEXT NOT NULL,
      ingredient_key TEXT NOT NULL,
      grams          REAL NOT NULL,
      source         TEXT NOT NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now'))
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

  migrateUsers();

  // Start weight of the profile ("Ich" tab).
  if (!all('SELECT id FROM weights LIMIT 1').length) {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    _db.run("INSERT INTO weights (id, entry_date, weight_kg, user_id) VALUES (?, ?, 121, 'default')", [newId(), date]);
  }
  flushDb();
}

const DEFAULT_USER = 'default';

// Existing data belongs to the first user; its profile/target settings move to user_settings.
function migrateUsers() {
  if (!all('SELECT id FROM users LIMIT 1').length) {
    _db.run("INSERT INTO users (id, name) VALUES (?, 'Stefan')", [DEFAULT_USER]);
    const copy = (table) => {
      for (const r of all(`SELECT key, value FROM ${table} WHERE key LIKE 'profile\\_%' ESCAPE '\\' OR key LIKE 'target\\_%' ESCAPE '\\'`)) {
        _db.run('INSERT OR IGNORE INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [DEFAULT_USER, r.key, String(r.value)]);
      }
    };
    copy('settings');
    copy('text_settings');
  }
  for (const table of ['meals', 'weights']) {
    if (!all(`PRAGMA table_info(${table})`).some((c) => c.name === 'user_id')) {
      _db.exec(`ALTER TABLE ${table} ADD COLUMN user_id TEXT NOT NULL DEFAULT '${DEFAULT_USER}'`);
    }
  }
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

module.exports = { DEFAULT_USER, initDb, getDb, all, get, run, newId, saveDb, flushDb };
