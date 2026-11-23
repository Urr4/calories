export interface Ingredient {
  id: string;
  name: string;
  barcode: string;
  productName: string | null;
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
}
