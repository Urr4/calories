import axios from 'axios';
import type {
  BarcodeProduct,
  DayStats, Ingredient, Meal, NutrientsPer100g, OffCandidate, ParsedItem, Targets, UsdaCandidate, WebCandidate,
} from '../types';

const api = axios.create({ baseURL: '/api' });

export function errorMessage(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
}

export const mealsApi = {
  warmup: () => api.post('/meals/warmup').catch(() => {}),
  parse: (text: string) =>
    api.post<{ items: ParsedItem[] }>('/meals/parse', { text }).then((r) => r.data.items),
  create: (meal: {
    date: string;
    text: string;
    items: { ingredientId: string; quantityG: number; estimated?: boolean }[];
  }) => api.post<Meal>('/meals', meal).then((r) => r.data),
  list: (date: string) => api.get<Meal[]>('/meals', { params: { date } }).then((r) => r.data),
  remove: (id: string) => api.delete(`/meals/${id}`),
  copy: (id: string, date: string) => api.post<Meal>(`/meals/${id}/copy`, { date }).then((r) => r.data),
  updateItem: (mealId: string, itemId: string, quantityG: number) =>
    api.put<Meal>(`/meals/${mealId}/items/${itemId}`, { quantityG }).then((r) => r.data),
  setPortion: (mealId: string, factor: number) =>
    api.put<Meal>(`/meals/${mealId}/portion`, { factor }).then((r) => r.data),
  removeItem: (mealId: string, itemId: string) => api.delete(`/meals/${mealId}/items/${itemId}`),
};

export const ingredientsApi = {
  list: (q = '') => api.get<Ingredient[]>('/ingredients', { params: { q } }).then((r) => r.data),
  update: (id: string, data: NutrientsPer100g & { name: string }) =>
    api.put<Ingredient>(`/ingredients/${id}`, data).then((r) => r.data),
  remove: (id: string) => api.delete(`/ingredients/${id}`),
  // Stores the decision that `name` is the product with this barcode.
  resolve: (name: string, barcode: string) =>
    api.post<Ingredient>('/ingredients', { name, barcode }).then((r) => r.data),
  // Looks up a scanned barcode without saving it.
  lookup: (barcode: string) =>
    api.get<BarcodeProduct>('/ingredients/lookup', { params: { barcode } }).then((r) => r.data),
  searchOff: (q: string) =>
    api.get<OffCandidate[]>('/ingredients/search', { params: { q, source: 'off' } }).then((r) => r.data),
  searchUsda: (q: string) =>
    api.get<UsdaCandidate[]>('/ingredients/search', { params: { q, source: 'usda' } }).then((r) => r.data),
  searchWeb: (q: string) =>
    api.get<WebCandidate[]>('/ingredients/search', { params: { q, source: 'web' } }).then((r) => r.data),
  // Stores a USDA hit or manually entered values under `name`.
  save: (
    name: string,
    data: NutrientsPer100g & {
      source: 'usda' | 'web' | 'manual' | 'openfoodfacts';
      sourceId?: string;
      productName?: string;
      barcode?: string;
    }
  ) => api.post<Ingredient>('/ingredients', { name, ...data }).then((r) => r.data),
};

export const statsApi = {
  get: (from: string, to: string) =>
    api.get<DayStats[]>('/stats', { params: { from, to } }).then((r) => r.data),
};

export const targetsApi = {
  get: () => api.get<Targets>('/targets').then((r) => r.data),
  save: (targets: Targets) => api.put<Targets>('/targets', targets).then((r) => r.data),
};

export interface OffConfigStatus {
  configured: boolean;
  username?: string;
  appUuid?: string;
  authenticatedAt?: string | null;
}

export const offConfigApi = {
  get: () => api.get<OffConfigStatus>('/off-config').then((r) => r.data),
  save: (username: string, password: string) =>
    api.post<OffConfigStatus>('/off-config', { username, password }).then((r) => r.data),
  remove: () => api.delete('/off-config'),
};

export const ollamaConfigApi = {
  get: () => api.get<{ url: string }>('/ollama-config').then((r) => r.data),
  save: (url: string) => api.put<{ url: string }>('/ollama-config', { url }).then((r) => r.data),
};
