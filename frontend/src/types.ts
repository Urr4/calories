export interface Ingredient {
  id: string;
  name: string;
  barcode: string | null;
  source: 'openfoodfacts' | 'usda' | 'manual';
  productName: string | null;
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
}

export interface OffCandidate {
  barcode: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  caloriesPer100g: number | null;
  proteinPer100g: number | null;
  fatPer100g: number | null;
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
}

export interface NutrientsPer100g {
  caloriesPer100g: number;
  saltPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
}

export interface ParsedItem {
  name: string;
  quantityG: number;
  ingredient: Ingredient | null;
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
}

export interface Meal extends Nutrients {
  id: string;
  date: string;
  text: string;
  createdAt: string;
  items: MealItem[];
}

export interface DayStats extends Nutrients {
  date: string;
}

export interface Targets {
  calories: number;
  saltG: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}
