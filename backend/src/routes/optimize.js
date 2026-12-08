const express = require('express');
const db = require('../db');
const ollama = require('../ollama');
const websearch = require('../websearch');
const { readTargets } = require('./targets');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_DAYS = 92;
const jobs = new Map();

const r1 = (v) => Math.round(v * 10) / 10;

// Compact text for the LLM: averages vs. targets, top foods, meals.
function collect(from, to) {
  const days = db.get(
    `SELECT COUNT(DISTINCT entry_date) AS n, COALESCE(SUM(calories),0) AS calories, COALESCE(SUM(protein_g),0) AS protein,
            COALESCE(SUM(carbs_g),0) AS carbs, COALESCE(SUM(fat_g),0) AS fat, COALESCE(SUM(salt_g),0) AS salt
     FROM meals WHERE entry_date BETWEEN ? AND ?`,
    [from, to]
  );
  if (!days.n) throw new Error('Im gewählten Zeitraum sind keine Mahlzeiten eingetragen.');
  const t = readTargets();
  const avg = (v) => r1(v / days.n);
  const foods = db.all(
    `SELECT i.name, COUNT(DISTINCT i.meal_id) AS times, SUM(i.quantity_g) AS g, SUM(i.calories) AS kcal,
            SUM(i.salt_g) AS salt, SUM(i.fat_g) AS fat, SUM(i.protein_g) AS protein, SUM(i.carbs_g) AS carbs
     FROM meal_items i JOIN meals m ON m.id = i.meal_id
     WHERE m.entry_date BETWEEN ? AND ? GROUP BY lower(i.name) ORDER BY kcal DESC LIMIT 30`,
    [from, to]
  );
  const meals = db.all(
    `SELECT text, COUNT(*) AS n FROM meals WHERE entry_date BETWEEN ? AND ? GROUP BY lower(text) ORDER BY n DESC LIMIT 25`,
    [from, to]
  );
  const line = (label, value, tg) => `- ${label}: ${value} (Soll ideal ${tg.ideal}, Min ${tg.min}, Max ${tg.max})`;
  const tg = (f) => ({ ideal: t.ideal[f], min: t.min[f], max: t.max[f] });
  const text = [
    `Zeitraum ${from} bis ${to}, ${days.n} Tage mit Einträgen. Durchschnitt pro Tag:`,
    line('Kalorien kcal', avg(days.calories), tg('calories')),
    line('Eiweiß g', avg(days.protein), tg('proteinG')),
    line('Kohlenhydrate g', avg(days.carbs), tg('carbsG')),
    line('Fett g', avg(days.fat), tg('fatG')),
    line('Salz g', avg(days.salt), tg('saltG')),
    '',
    'Häufigste Zutaten/Gerichte (Gesamtmenge im Zeitraum; Beitrag kcal / Salz g / Fett g):',
    ...foods.map((f) => `- ${f.name}: ${Math.round(f.g)} g in ${f.times} Mahlzeiten; ${Math.round(f.kcal)} kcal / ${r1(f.salt)} g / ${r1(f.fat)} g`),
    '',
    'Mahlzeiten (Text, Anzahl):',
    ...meals.map((m) => `- ${String(m.text).slice(0, 120)} (${m.n}x)`),
  ].join('\n');
  return {
    text,
    days: days.n,
    averages: { calories: avg(days.calories), proteinG: avg(days.protein), carbsG: avg(days.carbs), fatG: avg(days.fat), saltG: avg(days.salt) },
  };
}

async function gatherWeb(queries) {
  const seen = new Set();
  const hits = [];
  let failed = 0;
  for (const q of queries) {
    try {
      for (const h of await websearch.search(q, 4)) {
        if (seen.has(h.url)) continue;
        seen.add(h.url);
        hits.push({ ...h, snippet: h.snippet.slice(0, 320) });
      }
    } catch (err) {
      failed += 1;
      console.error(`[optimize] websearch "${q}" failed: ${err.message}`);
    }
  }
  return { hits: hits.slice(0, 12), webUsed: hits.length > 0, failed };
}

async function run(from, to, prompt) {
  const data = collect(from, to);
  const plan = await ollama.planDietAnalysis(data.text, prompt);
  const web = await gatherWeb(plan.queries);
  const advice = await ollama.adviseDiet(data.text, plan.findings, web.hits, prompt);
  return {
    from, to, days: data.days, averages: data.averages,
    findings: plan.findings, queries: plan.queries, webUsed: web.webUsed,
    ...advice,
  };
}

// Optional `prompt`: why the user wants to optimize (e.g. "ich bin oft müde").
// Runs as a job (LLM + web search take a while); poll GET /:jobId.
router.post('/', (req, res) => {
  const from = String(req.body?.from ?? '');
  const to = String(req.body?.to ?? '');
  const prompt = String(req.body?.prompt ?? '').trim().slice(0, 500);
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return res.status(400).json({ error: 'from und to (YYYY-MM-DD) erforderlich' });
  }
  if ((new Date(to) - new Date(from)) / 86400000 > MAX_DAYS) {
    return res.status(400).json({ error: `Zeitraum höchstens ${MAX_DAYS} Tage` });
  }
  const now = Date.now();
  for (const [k, j] of jobs) if (now - j.createdAt > JOB_TTL_MS) jobs.delete(k);
  const id = db.newId();
  const job = { status: 'pending', createdAt: now };
  jobs.set(id, job);
  run(from, to, prompt).then(
    (result) => Object.assign(job, { status: 'done', result }),
    (err) => {
      console.error(`Diet optimization failed: ${err.message}`);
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
