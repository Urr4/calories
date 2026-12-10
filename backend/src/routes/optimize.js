const express = require('express');
const db = require('../db');
const ollama = require('../ollama');
const websearch = require('../websearch');
const { readProfile, computeNeeds } = require('./profile');
const { readTargets } = require('./targets');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_DAYS = 92;
const DAILY_LINES_MAX_DAYS = 21;
const jobs = new Map();

const r1 = (v) => Math.round(v * 10) / 10;
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayCount = (from, to) => Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;

// ±15 % around the need counts as "im Zielbereich". Salt is a limit: only too much is a problem.
function status(value, need, { limit = false } = {}) {
  if (value > need * 1.15) return 'ZU HOCH';
  if (!limit && value < need * 0.85) return 'ZU NIEDRIG';
  return 'im Zielbereich';
}

function personText(needs) {
  const lines = [
    `Person: ${needs.ageYears} Jahre, ${needs.heightCm} cm, ${needs.weightKg} kg, Aktivität: ${needs.activityLabel}.`,
    `Ziel: ${needs.weeklyLossKg > 0 ? `${String(needs.weeklyLossKg).replace('.', ',')} kg pro Woche abnehmen` : 'Gewicht halten'}.`,
    `Berechneter Bedarf pro Tag: ${needs.calories} kcal (Erhaltungsbedarf ${needs.maintenanceCalories} kcal, Defizit ${needs.dailyDeficit} kcal), Eiweiß ${needs.proteinG} g, Kohlenhydrate ${needs.carbsG} g, Fett ${needs.fatG} g, Salz höchstens ${needs.saltG} g.`,
  ];
  return lines.join('\n');
}

// Compact text for the LLM: person and need, per-day averages with computed status,
// top foods with their share, meals. Everything the model must not calculate is computed here.
function collect(from, to, header = '') {
  const logged = db.get(
    `SELECT COUNT(DISTINCT entry_date) AS n, COALESCE(SUM(calories),0) AS calories, COALESCE(SUM(protein_g),0) AS protein,
            COALESCE(SUM(carbs_g),0) AS carbs, COALESCE(SUM(fat_g),0) AS fat, COALESCE(SUM(salt_g),0) AS salt
     FROM meals WHERE entry_date BETWEEN ? AND ?`,
    [from, to]
  );
  if (!logged.n) throw new Error('Im gewählten Zeitraum sind keine Mahlzeiten eingetragen.');
  const weight = db.get('SELECT weight_kg FROM weights ORDER BY entry_date DESC, created_at DESC, rowid DESC LIMIT 1')?.weight_kg ?? 121;
  const needs = computeNeeds(readProfile(), weight);
  needs.proteinG = Math.round(readTargets().ideal.proteinG);
  needs.carbsG = Math.max(Math.round((needs.calories - needs.proteinG * 4 - needs.fatG * 9) / 4), 0);
  const proteinRange = readTargets();
  const avg = (v) => r1(v / logged.n);
  const a = { calories: avg(logged.calories), proteinG: avg(logged.protein), carbsG: avg(logged.carbs), fatG: avg(logged.fat), saltG: avg(logged.salt) };
  const total = dayCount(from, to);

  const foods = db.all(
    `SELECT i.name, COUNT(DISTINCT i.meal_id) AS times, SUM(i.quantity_g) AS g, SUM(i.calories) AS kcal,
            SUM(i.salt_g) AS salt, SUM(i.fat_g) AS fat
     FROM meal_items i JOIN meals m ON m.id = i.meal_id
     WHERE m.entry_date BETWEEN ? AND ? GROUP BY lower(i.name)`,
    [from, to]
  );
  const top = new Map();
  for (const key of ['kcal', 'salt', 'fat']) {
    for (const f of [...foods].sort((x, y) => y[key] - x[key]).slice(0, 12)) top.set(f.name, f);
  }
  const meals = db.all(
    `SELECT text, COUNT(*) AS n FROM meals WHERE entry_date BETWEEN ? AND ? GROUP BY lower(text) ORDER BY n DESC LIMIT 20`,
    [from, to]
  );

  const out = [];
  if (header) out.push(header, '');
  out.push(
    personText(needs), '',
    `Zeitraum ${from} bis ${to}: Einträge an ${logged.n} von ${total} Tagen${logged.n < total ? ' (an den übrigen Tagen wurde nichts eingetragen, die Daten sind dort unvollständig)' : ''}.`,
    'Durchschnitt pro Tag (über die Tage mit Einträgen):',
    `- Kalorien: ${a.calories} kcal = ${pct(a.calories, needs.calories)} % des Bedarfs (${needs.calories}) -> ${status(a.calories, needs.calories)}; Bilanz gegenüber Erhaltungsbedarf ${Math.round(a.calories - needs.maintenanceCalories)} kcal pro Tag`,
    `- Eiweiß: ${a.proteinG} g (Bedarf ${needs.proteinG}) -> ${a.proteinG < proteinRange.min.proteinG ? 'ZU NIEDRIG' : a.proteinG > proteinRange.max.proteinG ? 'ZU HOCH' : 'im Zielbereich'} (eigenes Eiweißziel ${needs.proteinG} g, Spanne ${proteinRange.min.proteinG}-${proteinRange.max.proteinG} g)`,
    `- Kohlenhydrate: ${a.carbsG} g (Bedarf ${needs.carbsG}) -> ${status(a.carbsG, needs.carbsG)}`,
    `- Fett: ${a.fatG} g (Bedarf ${needs.fatG}) -> ${status(a.fatG, needs.fatG)}`,
    `- Salz: ${a.saltG} g (höchstens ${needs.saltG}) -> ${status(a.saltG, needs.saltG, { limit: true })}`,
    '',
    'Häufigste/auffälligste Lebensmittel (Anteil an den Kalorien / dem Salz / dem Fett des Zeitraums):',
    ...[...top.values()].sort((x, y) => y.kcal - x.kcal).map((f) =>
      `- ${f.name}: ${Math.round(f.g)} g in ${f.times} Mahlzeiten; Anteil ${pct(f.kcal, logged.calories)} % kcal / ${pct(f.salt, logged.salt)} % Salz / ${pct(f.fat, logged.fat)} % Fett`),
    '',
    'Mahlzeiten (Text, Anzahl):',
    ...meals.map((m) => `- ${String(m.text).slice(0, 120)} (${m.n}x)`)
  );
  if (total <= DAILY_LINES_MAX_DAYS) {
    const perDay = new Map(db.all(
      `SELECT entry_date AS d, SUM(calories) AS k, SUM(salt_g) AS s, SUM(carbs_g) AS c FROM meals
       WHERE entry_date BETWEEN ? AND ? GROUP BY entry_date`, [from, to]).map((r) => [r.d, r]));
    out.push('', 'Tageswerte:');
    for (let i = 0; i < total; i += 1) {
      const d = addDays(from, i);
      const r = perDay.get(d);
      out.push(`- ${d}: ${r ? `${Math.round(r.k)} kcal, Salz ${r1(r.s)} g, Kohlenhydrate ${Math.round(r.c)} g` : 'nichts eingetragen'}`);
    }
  }
  return { text: out.join('\n'), days: logged.n, averages: a };
}

// Weight context: since the last measurement (the previous one is the baseline).
function weightContext() {
  const rows = db.all('SELECT entry_date AS d, weight_kg AS kg FROM weights ORDER BY entry_date DESC, created_at DESC, rowid DESC LIMIT 2');
  if (rows.length < 2) throw Object.assign(new Error('Es werden mindestens zwei Gewichtsmessungen benötigt.'), { status: 409 });
  const [now, prev] = rows;
  if (now.kg < prev.kg) throw Object.assign(new Error('Das Gewicht ist gesunken, es gibt nichts zu erklären.'), { status: 409 });
  const from = prev.d < now.d ? addDays(prev.d, 1) : now.d;
  const to = now.d;
  const days = Math.max(dayCount(prev.d, now.d) - 1, 0);
  const diff = r1(now.kg - prev.kg);
  const goal = readProfile().weeklyLossKg;
  const expected = r1((goal * days) / 7);
  const header = `Gewicht: zuletzt ${prev.kg} kg am ${prev.d}, jetzt ${now.kg} kg am ${now.d} (${diff > 0 ? '+' : ''}${String(diff).replace('.', ',')} kg in ${days} Tagen). Bei ${String(goal).replace('.', ',')} kg Abnahme pro Woche wären ${expected > 0 ? `etwa -${String(expected).replace('.', ',')} kg` : 'keine Änderung'} zu erwarten. Betrachtet werden die Mahlzeiten ab dem Tag nach der letzten Messung.`;
  return { from, to, header };
}

async function gatherWeb(queries) {
  const seen = new Set();
  const hits = [];
  for (const q of queries) {
    try {
      for (const h of await websearch.search(q, 4)) {
        if (seen.has(h.url)) continue;
        seen.add(h.url);
        hits.push({ ...h, snippet: h.snippet.slice(0, 320) });
      }
    } catch (err) {
      console.error(`[optimize] websearch "${q}" failed: ${err.message}`);
    }
  }
  return { hits: hits.slice(0, 10), webUsed: hits.length > 0 };
}

async function run(kind, from, to, prompt, header) {
  const data = collect(from, to, header);
  const plan = await ollama.planDietAnalysis(data.text, prompt, kind);
  const web = await gatherWeb(plan.queries);
  const advice = await ollama.adviseDiet(data.text, plan.findings, web.hits, prompt, kind);
  return {
    from, to, days: data.days, averages: data.averages,
    findings: plan.findings, queries: plan.queries, webUsed: web.webUsed,
    ...advice,
  };
}

// kind 'diet' (default): analysis of from..to. kind 'weight' ("Was war los?"): why the
// weight did not drop since the last measurement; the period is derived from the
// weights. Optional `prompt` = reason / extra question. Runs as a job; poll GET /:jobId.
router.post('/', (req, res) => {
  const kind = req.body?.kind === 'weight' ? 'weight' : 'diet';
  const prompt = String(req.body?.prompt ?? '').trim().slice(0, 500);
  let from = String(req.body?.from ?? '');
  let to = String(req.body?.to ?? '');
  let header = '';
  if (kind === 'weight') {
    try {
      ({ from, to, header } = weightContext());
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  } else if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return res.status(400).json({ error: 'from und to (YYYY-MM-DD) erforderlich' });
  }
  if (dayCount(from, to) > MAX_DAYS) return res.status(400).json({ error: `Zeitraum höchstens ${MAX_DAYS} Tage` });
  const now = Date.now();
  for (const [k, j] of jobs) if (now - j.createdAt > JOB_TTL_MS) jobs.delete(k);
  const id = db.newId();
  const job = { status: 'pending', createdAt: now };
  jobs.set(id, job);
  run(kind, from, to, prompt, header).then(
    (result) => Object.assign(job, { status: 'done', result }),
    (err) => {
      console.error(`Diet analysis (${kind}) failed: ${err.message}`);
      Object.assign(job, { status: 'error', error: err.message || 'Analyse fehlgeschlagen' });
    }
  );
  res.status(202).json({ jobId: id });
});

router.get('/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Analyse nicht gefunden (Server neu gestartet?)' });
  if (job.status === 'done') return res.json({ status: 'done', ...job.result });
  if (job.status === 'error') return res.json({ status: 'error', error: job.error });
  res.json({ status: 'pending', seconds: Math.round((Date.now() - job.createdAt) / 1000) });
});

module.exports = router;
