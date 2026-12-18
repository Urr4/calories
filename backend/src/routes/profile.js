const express = require('express');
const db = require('../db');
const { getSettings, setSetting, currentWeight } = require('../userctx');

const { readTargets } = require('./targets');
const router = express.Router();

const ACTIVITY = {
  none: { label: 'Keine (sitzend, kaum Sport)', factor: 1.2 },
  low: { label: 'Wenig (1–3x Sport/Woche)', factor: 1.375 },
  moderate: { label: 'Moderat (3–5x Sport/Woche)', factor: 1.55 },
  high: { label: 'Hoch (6–7x Sport/Woche)', factor: 1.725 },
  very_high: { label: 'Sehr hoch (körperliche Arbeit + Sport)', factor: 1.9 },
};

const DEFAULTS = { birthDate: '1986-02-08', activity: 'none', heightCm: 184, weeklyLossKg: 0.5, handCm: 19 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function readProfile(userId) {
  const s = getSettings(userId);
  const num = (key, def) => (s.has(key) && Number.isFinite(Number(s.get(key))) ? Number(s.get(key)) : def);
  return {
    birthDate: s.get('profile_birth_date') ?? DEFAULTS.birthDate,
    activity: s.get('profile_activity') ?? DEFAULTS.activity,
    heightCm: num('profile_height_cm', DEFAULTS.heightCm),
    weeklyLossKg: num('profile_weekly_loss_kg', DEFAULTS.weeklyLossKg),
    handCm: num('profile_hand_cm', DEFAULTS.handCm),
  };
}

const withWeight = (userId) => ({ ...readProfile(userId), currentWeightKg: currentWeight(userId) });

router.get('/', (req, res) => res.json(withWeight(req.userId)));

router.put('/', (req, res) => {
  const b = req.body ?? {};
  const birth = new Date(`${b.birthDate}T00:00:00Z`);
  if (!DATE_RE.test(b.birthDate ?? '') || Number.isNaN(birth.getTime()) || birth > new Date()) {
    return res.status(400).json({ error: 'Ungültiges Geburtsdatum' });
  }
  if (!ACTIVITY[b.activity]) return res.status(400).json({ error: 'Ungültiges Aktivitätslevel' });
  const height = Number(b.heightCm);
  if (!Number.isFinite(height) || height < 100 || height > 250) {
    return res.status(400).json({ error: 'Größe muss zwischen 100 und 250 cm liegen' });
  }
  const loss = Number(b.weeklyLossKg);
  if (!Number.isFinite(loss) || loss < 0 || loss > 1.5) {
    return res.status(400).json({ error: 'Abnehmziel muss zwischen 0 und 1,5 kg pro Woche liegen' });
  }
  const hand = b.handCm === undefined ? readProfile(req.userId).handCm : Number(b.handCm);
  if (!Number.isFinite(hand) || hand < 12 || hand > 25) {
    return res.status(400).json({ error: 'Handlänge muss zwischen 12 und 25 cm liegen' });
  }
  const u = req.userId;
  setSetting(u, 'profile_birth_date', b.birthDate);
  setSetting(u, 'profile_activity', b.activity);
  setSetting(u, 'profile_height_cm', height);
  setSetting(u, 'profile_weekly_loss_kg', loss);
  setSetting(u, 'profile_hand_cm', hand);
  res.json(withWeight(u));
});

function ageYears(birthDate, now = new Date()) {
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
}

const MIN_CALORIES = 1500;
const KCAL_PER_KG_FAT = 7700;

// Daily need from current weight, age, height, activity and weekly loss goal:
// Mifflin-St Jeor (male) x activity factor, minus the deficit for the goal.
// Protein 1.6 g/kg body weight, fat 25 % of the calories, carbs the rest.
function computeNeeds(p, weightKg, now = new Date()) {
  const age = ageYears(p.birthDate, now);
  const bmr = 10 * weightKg + 6.25 * p.heightCm - 5 * age + 5;
  const tdee = bmr * ACTIVITY[p.activity].factor;
  const deficit = (p.weeklyLossKg * KCAL_PER_KG_FAT) / 7;
  const warnings = [];
  let calories = tdee - deficit;
  if (calories < MIN_CALORIES) {
    warnings.push(`Das Abnehmziel würde unter ${MIN_CALORIES} kcal führen; der Bedarf wurde auf ${MIN_CALORIES} kcal begrenzt.`);
    calories = MIN_CALORIES;
  }
  const proteinG = 1.6 * weightKg;
  const fatG = (0.25 * calories) / 9;
  const carbsG = Math.max((calories - proteinG * 4 - fatG * 9) / 4, 0);
  const r = (v) => Math.round(v);
  return {
    weightKg, ageYears: age, heightCm: p.heightCm, activity: p.activity,
    activityLabel: ACTIVITY[p.activity].label, weeklyLossKg: p.weeklyLossKg,
    bmr: r(bmr), maintenanceCalories: r(tdee), dailyDeficit: r(tdee - calories),
    calories: r(calories), proteinG: r(proteinG), fatG: r(fatG), carbsG: r(carbsG), saltG: 6,
    warnings,
  };
}

// Needs with the own protein target (1.6 g/kg is far too high at a high body weight); carbs are the rest.
function needsFor(userId, weightKg) {
  const needs = computeNeeds(readProfile(userId), weightKg);
  needs.proteinG = Math.round(readTargets(userId).ideal.proteinG);
  needs.carbsG = Math.max(Math.round((needs.calories - needs.proteinG * 4 - needs.fatG * 9) / 4), 0);
  return needs;
}

// Minimum / optimum / maximum per nutrient, derived from the need. Protein keeps the own
// target range; fat 20-35 % and carbs 40-60 % of the calories; salt up to 6 g.
function proposeTargets(needs, current) {
  const r = Math.round;
  const clamp = (min, ideal, max) => ({ min: Math.min(min, ideal), ideal, max: Math.max(max, ideal) });
  const kcal = clamp(r(needs.calories * 0.9), needs.calories, r(Math.min(needs.calories * 1.1, Math.max(needs.maintenanceCalories, needs.calories))));
  const fat = clamp(r((needs.calories * 0.2) / 9), needs.fatG, r((needs.calories * 0.35) / 9));
  const carbs = clamp(r((needs.calories * 0.4) / 4), needs.carbsG, r((needs.calories * 0.6) / 4));
  const protein = { min: current.min.proteinG, ideal: needs.proteinG, max: Math.max(current.max.proteinG, needs.proteinG) };
  protein.min = Math.min(protein.min, protein.ideal);
  const salt = { min: 2, ideal: 5, max: needs.saltG };
  const by = { calories: kcal, fatG: fat, carbsG: carbs, proteinG: protein, saltG: salt };
  const out = { min: {}, ideal: {}, max: {} };
  for (const [field, v] of Object.entries(by)) for (const level of ['min', 'ideal', 'max']) out[level][field] = v[level];
  return out;
}

router.get('/needs', (req, res) => {
  const weight = currentWeight(req.userId);
  if (weight == null) return res.status(400).json({ error: 'Kein Gewicht erfasst' });
  const needs = needsFor(req.userId, weight);
  res.json({ ...needs, proposed: proposeTargets(needs, readTargets(req.userId)), current: readTargets(req.userId) });
});

module.exports = router;
module.exports.computeNeeds = computeNeeds;
module.exports.readProfile = readProfile;
module.exports.needsFor = needsFor;
