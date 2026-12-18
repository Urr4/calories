const { default: fetch } = require('node-fetch');
const stubData = require('./off-stub-data.json');
const db = require('./db');

const OFF_MODE = (process.env.OFF_MODE || 'stub').toLowerCase();

const APP_NAME = 'Calories';
const APP_VERSION = '0.0.1';
const USER_AGENT = `${APP_NAME}/${APP_VERSION} (schubert.inf@gmail.com)`;
const OFF_BASE_URL = 'https://world.openfoodfacts.org';

// Looks up nutrition data for a barcode. Returns null if not found.
// In "stub" mode (default, used for local development), data is read from a
// small local fixture file so the barcode-scan flow can be tested without
// internet access or hitting Open Food Facts rate limits.
// In "live" mode (used in deployment), the real Open Food Facts API is called,
// authenticated with the credentials configured on the config page (if any).
async function lookupBarcode(barcode) {
  if (OFF_MODE === 'live') {
    return lookupLive(barcode);
  }
  return lookupStub(barcode);
}

function lookupStub(barcode) {
  const entry = stubData.find((item) => item.barcode === barcode);
  if (!entry) return null;
  return {
    name: entry.name,
    caloriesPer100g: entry.calories_per_100g,
    proteinPer100g: entry.protein_per_100g,
    fatPer100g: entry.fat_per_100g,
    carbsPer100g: entry.carbs_per_100g,
    saltPer100g: entry.salt_per_100g,
    barcode,
    warnings: [],
    source: 'stub',
  };
}

async function lookupLive(barcode) {
  const config = getConfig();
  await ensureLoggedIn(config);

  // Scanners often drop the leading zero of an EAN-13 (UPC-A reads as 12 digits).
  const candidates = [barcode];
  if (barcode.length < 13) candidates.push(barcode.padStart(13, '0'));
  for (const code of candidates) {
    const product = await fetchProduct(code, config);
    if (product) return product;
  }
  return null;
}

async function fetchProduct(barcode, config) {
  const url = new URL(`${OFF_BASE_URL}/api/v2/product/${encodeURIComponent(barcode)}.json`);
  applyAppParams(url, config);

  const res = await fetch(url, { headers: buildHeaders(config) });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.status !== 1 || !data.product) return null;

  const p = data.product;
  return {
    name: p.product_name || p.generic_name || 'Unbekanntes Produkt',
    brand: p.brands || null,
    barcode: p.code || barcode,
    imageUrl: p.image_front_small_url || null,
    servingSize: p.serving_size || null,
    ...readNutrition(p.nutriments || {}),
    source: 'openfoodfacts',
  };
}

const num = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

// Extracts per-100g values. Missing values used to silently become 0, which
// made products look wrong: kcal is now derived from kJ (or the macros) when
// only those are published, and everything that had to be guessed or looks
// inconsistent is reported in `warnings` so the user can check it.
function readNutrition(n) {
  const warnings = [];
  const protein = num(n['proteins_100g']);
  const fat = num(n['fat_100g']);
  const carbs = num(n['carbohydrates_100g']);
  const macrosKnown = protein != null && fat != null && carbs != null;
  const fromMacros = macrosKnown ? protein * 4 + carbs * 4 + fat * 9 : null;

  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null) {
    const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
    if (kj != null) {
      kcal = kj / 4.184;
      warnings.push('Kalorien aus kJ umgerechnet.');
    } else if (fromMacros != null) {
      kcal = fromMacros;
      warnings.push('Kalorien aus den Makros geschätzt.');
    }
  }

  const missing = [];
  if (kcal == null) missing.push('Kalorien');
  if (protein == null) missing.push('Eiweiß');
  if (fat == null) missing.push('Fett');
  if (carbs == null) missing.push('Kohlenhydrate');
  if (n['salt_100g'] == null && n['sodium_100g'] == null) missing.push('Salz');
  if (missing.length) warnings.push(`In Open Food Facts fehlt: ${missing.join(', ')} (als 0 angenommen).`);

  if (kcal != null && fromMacros != null && fromMacros > 20 && Math.abs(kcal - fromMacros) > Math.max(40, fromMacros * 0.3)) {
    warnings.push(`Kalorien (${Math.round(kcal)}) passen nicht zu den Makros (≈ ${Math.round(fromMacros)} kcal). Bitte mit der Packung vergleichen.`);
  }
  if ((protein ?? 0) + (fat ?? 0) + (carbs ?? 0) > 100) {
    warnings.push('Die Makros ergeben mehr als 100 g je 100 g. Bitte mit der Packung vergleichen.');
  }
  return {
    caloriesPer100g: Math.round((kcal ?? 0) * 10) / 10,
    proteinPer100g: protein ?? 0,
    fatPer100g: fat ?? 0,
    carbsPer100g: carbs ?? 0,
    saltPer100g: saltFrom(n),
    fiberPer100g: num(n['fiber_100g']),
    warnings,
  };
}

// Text search for the ingredient picker. Returns
// [{ barcode, name, brand, imageUrl, caloriesPer100g, proteinPer100g, fatPer100g,
// carbsPer100g, saltPer100g }]. The classic search endpoint delivers nutrition
// values and images in one call; if it is unavailable (it is rate limited) we
// fall back to the newer search service plus one product lookup per hit.
async function searchProducts(query, limit = 10) {
  if (OFF_MODE !== 'live') {
    const q = query.toLowerCase();
    return stubData
      .filter((i) => i.name.toLowerCase().includes(q))
      .slice(0, limit)
      .map((i) => ({
        barcode: i.barcode,
        name: i.name,
        brand: null,
        imageUrl: null,
        caloriesPer100g: i.calories_per_100g,
        proteinPer100g: i.protein_per_100g,
        fatPer100g: i.fat_per_100g,
        carbsPer100g: i.carbs_per_100g,
        saltPer100g: i.salt_per_100g,
      }));
  }
  try {
    const rich = await searchRich(query, limit);
    if (rich.length) return rich;
  } catch (err) {
    console.warn(`[off] detailed search failed, falling back: ${err.message}`);
  }
  return searchNamesOnly(query, limit);
}

async function searchRich(query, limit) {
  const url = new URL(`${OFF_BASE_URL}/cgi/search.pl`);
  url.searchParams.set('search_terms', query);
  url.searchParams.set('search_simple', '1');
  url.searchParams.set('action', 'process');
  url.searchParams.set('json', '1');
  url.searchParams.set('lc', 'de');
  url.searchParams.set('page_size', String(limit));
  url.searchParams.set('fields', 'code,product_name,generic_name,brands,image_front_small_url,nutriments');
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data.products || [])
    .filter((p) => p.code && (p.product_name || p.generic_name))
    .map((p) => {
      const n = p.nutriments || {};
      const has = (k) => n[k] != null;
      return {
        barcode: p.code,
        name: p.product_name || p.generic_name,
        brand: p.brands ? p.brands.split(',').map((b) => b.trim()).filter(Boolean).join(', ') : null,
        imageUrl: p.image_front_small_url || null,
        caloriesPer100g: has('energy-kcal_100g') ? n['energy-kcal_100g'] : null,
        proteinPer100g: has('proteins_100g') ? n['proteins_100g'] : null,
        fatPer100g: has('fat_100g') ? n['fat_100g'] : null,
        carbsPer100g: has('carbohydrates_100g') ? n['carbohydrates_100g'] : null,
        saltPer100g: has('salt_100g') || has('sodium_100g') ? saltFrom(n) : null,
        fiberPer100g: has('fiber_100g') ? n['fiber_100g'] : null,
      };
    });
}

async function searchNamesOnly(query, limit) {
  const url = new URL('https://search.openfoodfacts.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('page_size', String(limit));
  url.searchParams.set('langs', 'de,en');
  url.searchParams.set('fields', 'code,product_name,brands');
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Open Food Facts antwortete mit HTTP ${res.status}`);
  const data = await res.json();
  const hits = (data.hits || []).filter((h) => h.code && h.product_name);
  // Enrich every hit with nutrition + image via the (less restricted) product endpoint.
  return Promise.all(
    hits.map(async (h) => {
      const base = {
        barcode: h.code,
        name: h.product_name,
        brand: Array.isArray(h.brands) ? h.brands.filter((b) => !b.includes(':')).join(', ') || null : null,
        imageUrl: null,
        caloriesPer100g: null,
        proteinPer100g: null,
        fatPer100g: null,
        carbsPer100g: null,
        saltPer100g: null,
        fiberPer100g: null,
      };
      try {
        const u = new URL(`${OFF_BASE_URL}/api/v2/product/${encodeURIComponent(h.code)}.json`);
        u.searchParams.set('fields', 'image_front_small_url,nutriments');
        const r = await fetch(u, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return base;
        const p = (await r.json()).product || {};
        const n = p.nutriments || {};
        const val = (k) => (n[k] != null ? n[k] : null);
        return {
          ...base,
          imageUrl: p.image_front_small_url || null,
          caloriesPer100g: val('energy-kcal_100g'),
          proteinPer100g: val('proteins_100g'),
          fatPer100g: val('fat_100g'),
          carbsPer100g: val('carbohydrates_100g'),
          saltPer100g: n['salt_100g'] != null || n['sodium_100g'] != null ? saltFrom(n) : null,
          fiberPer100g: val('fiber_100g'),
        };
      } catch {
        return base;
      }
    })
  );
}

// Falls back to sodium (salt = sodium * 2.5) if no salt value is published.
function saltFrom(nutriments) {
  if (nutriments['salt_100g'] != null) return nutriments['salt_100g'];
  if (nutriments['sodium_100g'] != null) return nutriments['sodium_100g'] * 2.5;
  return 0;
}

// Reads the stored Open Food Facts config (username/password/app_uuid/session
// cookie). Returns null if no credentials have been configured yet.
function getConfig() {
  return db.get('SELECT * FROM off_config WHERE id = ?', ['default']);
}

// Returns { username, configured, appUuid, authenticatedAt } without the
// password, safe to send to the frontend.
function getPublicConfig() {
  const config = getConfig();
  if (!config) return { configured: false };
  return {
    configured: true,
    username: config.username,
    appUuid: config.app_uuid,
    authenticatedAt: config.authenticated_at || null,
  };
}

function clearConfig() {
  db.run('DELETE FROM off_config WHERE id = ?', ['default']);
}

function buildHeaders(config, extra = {}) {
  const headers = { 'User-Agent': USER_AGENT, ...extra };
  if (config && config.session_cookie) {
    headers['Cookie'] = config.session_cookie;
  }
  return headers;
}

function applyAppParams(url, config) {
  url.searchParams.set('app_name', APP_NAME);
  url.searchParams.set('app_version', APP_VERSION);
  if (config && config.app_uuid) {
    url.searchParams.set('app_uuid', config.app_uuid);
  }
}

// Logs in again with the stored credentials if we have credentials but no
// session cookie yet (e.g. right after saving them, or after an explicit
// logout). Never throws - lookups fall back to unauthenticated requests
// (which Open Food Facts still allows for reads) if login fails.
async function ensureLoggedIn(config) {
  if (!config || config.session_cookie || !config.username || !config.password) return;
  try {
    await login(config.username, config.password);
  } catch (err) {
    console.error('Open Food Facts auto-login failed', err);
  }
}

// Performs the initial login request against Open Food Facts' auth endpoint
// and stores the resulting session cookie so it can be reused on later
// requests, as documented at
// https://openfoodfacts.github.io/openfoodfacts-server/api/tutorial-off-api/
async function login(username, password) {
  if (!username || !password) {
    throw new Error('username and password are required');
  }

  const config = getConfig();
  const appUuid = (config && config.app_uuid) || newSaltedUuid();

  const body = new URLSearchParams({
    user_id: username,
    password,
    app_name: APP_NAME,
    app_version: APP_VERSION,
    app_uuid: appUuid,
    body: '1',
  });

  const res = await fetch(`${OFF_BASE_URL}/cgi/auth.pl`, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    redirect: 'manual',
  });

  const data = await res.json().catch(() => ({}));
  const setCookies = res.headers.raw ? res.headers.raw()['set-cookie'] : null;

  if (!res.ok || data.status !== 1) {
    const reason = data.status_verbose || `HTTP ${res.status}`;
    throw new Error(`Anmeldung bei Open Food Facts fehlgeschlagen (${reason}). Bitte Benutzername und Passwort prüfen.`);
  }

  const sessionCookie = setCookies && setCookies.length
    ? setCookies.map((c) => c.split(';')[0]).join('; ')
    : null;

  db.run(
    `INSERT INTO off_config (id, username, password, app_uuid, session_cookie, authenticated_at, updated_at)
     VALUES ('default', ?, ?, ?, ?, datetime('now'), datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       username = excluded.username,
       password = excluded.password,
       app_uuid = excluded.app_uuid,
       session_cookie = COALESCE(excluded.session_cookie, off_config.session_cookie),
       authenticated_at = excluded.authenticated_at,
       updated_at = excluded.updated_at`,
    [username, password, appUuid, sessionCookie]
  );

  return getPublicConfig();
}

// A UUIDv4 already contains 122 bits of randomness; we additionally mix in
// the current time and an extra random salt so the value can't be derived
// from the UUID generator's output alone, as requested ("salted uuid").
function newSaltedUuid() {
  const { v4: uuidv4 } = require('uuid');
  const crypto = require('crypto');
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(`${uuidv4()}:${Date.now()}:${salt}`).digest('hex');
  return [hash.slice(0, 8), hash.slice(8, 12), `4${hash.slice(13, 16)}`, hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

module.exports = { lookupBarcode, searchProducts, login, getPublicConfig, clearConfig, OFF_MODE };
