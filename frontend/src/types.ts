export type IngredientKind = 'ingredient' | 'dish';

export type IngredientAccuracy = 'precise' | 'estimated';

export interface Ingredient {
  id: string;
  name: string;
  barcode: string | null;
  source: 'openfoodfacts' | 'usda' | 'web' | 'manual';
  kind: IngredientKind;
  accuracy: IngredientAccuracy;
  nutritionState: 'raw' | 'cooked';
  productName: string | null;
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number | null;
}

export interface OffCandidate {
  barcode: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  caloriesPer100g: number | null;
  proteinPer100g: number | null;
  fatPer100g: number | null;
  fiberPer100g?: number | null;
  carbsPer100g: number | null;
  saltPer100g: number | null;
}

export interface UsdaCandidate {
  source: 'usda';
  sourceId: string;
  name: string;
  originalName: string;
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number | null;
}

export interface WebCandidate {
  source: 'web';
  sourceId: string;
  name: string;
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number | null;
  sources: { title: string; url: string }[];
}

export interface BarcodeProduct extends NutrientsPer100g {
  barcode: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  servingSize: string | null;
  warnings: string[];
}

export interface NutrientsPer100g {
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number | null;
}

export interface ParsedItem {
  name: string;
  quantityG: number;
  estimated?: boolean;
  state?: 'cooked' | 'raw' | null;
  unit?: string | null;
  count?: number | null;
  unitNote?: string | null;
  ingredient: Ingredient | null;
}

export interface PlateItem {
  name: string;
  rawG: number;
  quantityG: number;
  adjusted: boolean;
  given?: boolean;
  ingredient: Ingredient | null;
}

export interface PlateEstimate {
  estimateId: string;
  items: PlateItem[];
}

export interface PlateFeedbackRow {
  origName?: string;
  rawG?: number;
  given?: boolean;
  name: string;
  quantityG: number;
  removed?: boolean;
}

export interface Nutrients {
  calories: number;
  saltG: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealItem extends Nutrients {
  id: string;
  name: string;
  quantityG: number;
  estimated: boolean;
  note?: string | null;
}

export interface Meal extends Nutrients {
  id: string;
  date: string;
  text: string;
  createdAt: string;
  portion: number;
  kind: 'ingredients' | 'dish';
  items: MealItem[];
}

export interface DayStats extends Nutrients {
  date: string;
}

export interface TargetAmounts {
  calories: number;
  saltG: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

// Daily amounts in three variants: lower bound, ideal and upper bound.
export interface Targets {
  min: TargetAmounts;
  ideal: TargetAmounts;
  max: TargetAmounts;
}

export interface WeightEntry {
  id: string;
  date: string;
  weightKg: number;
}

export type ActivityLevel = 'none' | 'low' | 'moderate' | 'high' | 'very_high';

export interface Profile {
  birthDate: string;
  activity: ActivityLevel;
  heightCm: number;
  weeklyLossKg: number;
  handCm: number;
  currentWeightKg: number | null;
}

export interface NutrientNeeds {
  weightKg: number;
  ageYears: number;
  heightCm: number;
  activityLabel: string;
  weeklyLossKg: number;
  bmr: number;
  maintenanceCalories: number;
  dailyDeficit: number;
  calories: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  saltG: number;
  warnings: string[];
  proposed: Targets;
  current: Targets;
}

export interface AppUser {
  id: string;
  name: string;
}

export interface TargetHistoryEntry {
  date: string;
  at: string;
  targets: Targets;
}

export interface MealPreview {
  items: { name: string; quantityG: number; known: boolean; note?: string | null; calories?: number; saltG?: number; proteinG?: number; carbsG?: number; fatG?: number }[];
  total: Nutrients;
  day: Nutrients;
}

export interface MealSuggestion {
  name: string;
  prep: string;
  items: (Nutrients & { ingredientId: string; name: string; quantityG: number })[];
  total: Nutrients;
  consumed: Nutrients;
  after: Nutrients;
  ideal: Nutrients;
  // Nutrients already at/over the ideal value today.
  over: (keyof Nutrients)[];
}

export interface DietAdvice {
  from: string;
  to: string;
  days: number;
  averages: Nutrients;
  findings: { topic: string; issue: string }[];
  queries: string[];
  webUsed: boolean;
  summary: string;
  recommendations: { title: string; problem: string; advice: string; replace?: string; alternatives?: string[]; meals?: string[]; sources: { title: string; url: string }[] }[];
}
