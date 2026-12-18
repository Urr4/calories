import axios from 'axios';
import type {
  AppUser, MealPreview, TargetHistoryEntry,
  BarcodeProduct,
  DayStats, DietAdvice, MealSuggestion, Ingredient, IngredientAccuracy, IngredientKind, Meal, NutrientNeeds, NutrientsPer100g, OffCandidate, ParsedItem, PlateEstimate, PlateFeedbackRow, Profile, Targets,
  UsdaCandidate, WebCandidate, WeightEntry,
} from '../types';

const api = axios.create({ baseURL: '/api' });

const USER_KEY = 'calories.userId';
export const currentUserId = () => localStorage.getItem(USER_KEY);
export const setCurrentUserId = (id: string) => localStorage.setItem(USER_KEY, id);
api.interceptors.request.use((config) => {
  const id = currentUserId();
  if (id) config.headers.set('X-User-Id', id);
  return config;
});

export const usersApi = {
  list: () => api.get<{ users: AppUser[]; currentId: string }>('/users').then((r) => r.data),
  create: (name: string) => api.post<AppUser>('/users', { name }).then((r) => r.data),
  rename: (id: string, name: string) => api.put<AppUser>(`/users/${id}`, { name }).then((r) => r.data),
};

export function errorMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { error?: string } }; message?: string };
  return e?.response?.data?.error || (e?.message ? `${fallback} (${e.message})` : fallback);
}

export const mealsApi = {
  warmup: () => api.post('/meals/warmup').catch(() => {}),
  parse: (text: string) =>
    api.post<{ items: ParsedItem[] }>('/meals/parse', { text }).then((r) => r.data.items),
  // Finds an already stored dish for the text (also other spellings).
  dishLookup: (text: string) =>
    api.post<{ name: string; dish: Ingredient | null }>('/meals/dish-lookup', { text }).then((r) => r.data),
  create: (meal: {
    date: string;
    text: string;
    kind?: 'ingredients' | 'dish';
    items: { ingredientId: string; quantityG: number; estimated?: boolean; state?: 'cooked' | 'raw' | null; unit?: string | null; unitCount?: number | null }[];
  }) => api.post<Meal>('/meals', meal).then((r) => r.data),
  preview: (date: string, items: { ingredientId?: string; name: string; quantityG: number; state?: 'cooked' | 'raw' | null }[]) =>
    api.post<MealPreview>('/meals/preview', { date, items }).then((r) => r.data),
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
  list: (q = '', kind?: IngredientKind, accuracy?: IngredientAccuracy) =>
    api.get<Ingredient[]>('/ingredients', { params: { q, kind, accuracy } }).then((r) => r.data),
  update: (id: string, data: NutrientsPer100g & { fiberPer100g?: number | null; name: string; kind?: IngredientKind; accuracy?: IngredientAccuracy; nutritionState?: 'raw' | 'cooked' }) =>
    api.put<Ingredient>(`/ingredients/${id}`, data).then((r) => r.data),
  remove: (id: string) => api.delete(`/ingredients/${id}`),
  estimateFiber: (id: string) =>
    api.post<{ fiberPer100g: number | null }>(`/ingredients/${id}/estimate-fiber`).then((r) => r.data),
  setFiber: (id: string, fiberPer100g: number) =>
    api.put<Ingredient>(`/ingredients/${id}/fiber`, { fiberPer100g }).then((r) => r.data),
  // Stores the decision that `name` is the product with this barcode.
  resolve: (name: string, barcode: string, kind: IngredientKind = 'ingredient') =>
    api.post<Ingredient>('/ingredients', { name, barcode, kind }).then((r) => r.data),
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
      fiberPer100g?: number | null;
      source: 'usda' | 'web' | 'manual' | 'openfoodfacts';
      sourceId?: string;
      productName?: string;
      barcode?: string;
      kind?: IngredientKind;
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
  history: () => api.get<TargetHistoryEntry[]>('/targets/history').then((r) => r.data),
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

export interface OllamaConfig {
  url: string;
  mac: string;
  broadcast: string;
  launcherUrl: string;
  tokenSet: boolean;
}

export const ollamaConfigApi = {
  get: () => api.get<OllamaConfig>('/ollama-config').then((r) => r.data),
  // launcherToken: empty keeps the stored token.
  save: (c: Omit<OllamaConfig, 'tokenSet'> & { launcherToken?: string }) =>
    api.put<OllamaConfig>('/ollama-config', c).then((r) => r.data),
};

export type OllamaState = 'online' | 'ollama_stopped' | 'helper_missing' | 'pc_off';

export interface OllamaStatus {
  state: OllamaState;
  wakeConfigured: boolean;
  launcherConfigured: boolean;
  details?: string[];
}

export const ollamaStatusApi = {
  get: () => api.get<OllamaStatus>('/ollama-status').then((r) => r.data),
  start: () => api.post('/ollama-status/start'),
  stop: () => api.post('/ollama-status/stop'),
  wake: () => api.post('/ollama-status/wake'),
};

export const weightsApi = {
  // Last 10 measurements, or all measurements in from..to if given.
  list: (range?: { from?: string; to?: string }) =>
    api.get<WeightEntry[]>('/weights', { params: range }).then((r) => r.data),
  add: (weightKg: number) => api.post<WeightEntry>('/weights', { weightKg }).then((r) => r.data),
};

export const profileApi = {
  get: () => api.get<Profile>('/profile').then((r) => r.data),
  save: (p: Omit<Profile, 'currentWeightKg'>) => api.put<Profile>('/profile', p).then((r) => r.data),
  needs: () => api.get<NutrientNeeds>('/profile/needs').then((r) => r.data),
};

export const plateApi = {
  // Image as base64 data URL (JPEG); the size reference is the hand length from the profile.
  // hint: optional description of the plate (may contain amounts). The analysis
  // runs as a server-side job (can take minutes); polls until it is done.
  estimate: async (image: string, hint = '') => {
    const { jobId } = (await api.post<{ jobId: string }>('/plate/estimate', { image, hint })).data;
    const deadline = Date.now() + 6 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      let job: ({ status: 'pending' } | { status: 'error'; error: string } | ({ status: 'done' } & PlateEstimate));
      try {
        job = (await api.get(`/plate/estimate/${jobId}`)).data;
      } catch (err) {
        // A short network hiccup (e.g. app in background) must not abort the analysis.
        if ((err as { response?: unknown }).response) throw err;
        continue;
      }
      if (job.status === 'error') throw Object.assign(new Error(job.error), { response: { data: { error: job.error } } });
      if (job.status === 'done') return { estimateId: job.estimateId, items: job.items } as PlateEstimate;
    }
    throw Object.assign(new Error('timeout'), { response: { data: { error: 'Die Analyse dauert länger als 6 Minuten. Läuft Ollama / das Vision-Modell?' } } });
  },
  feedback: (estimateId: string, items: PlateFeedbackRow[]) =>
    api.post(`/plate/${estimateId}/feedback`, { items }),
};

export const suggestApi = {
  meal: (date: string, avoid: string[] = []) =>
    api.post<MealSuggestion>('/suggest/meal', { date, avoid }, { timeout: 3 * 60 * 1000 }).then((r) => r.data),
};

export const optimizeApi = {
  // Runs as a server-side job (LLM + web search take minutes); polls until done.
  // kind 'weight' ("Was war los?") derives the period from the last two weights.
  run: async (kind: 'diet' | 'weight', from: string, to: string, prompt = '') => {
    const { jobId } = (await api.post<{ jobId: string }>('/optimize', { kind, from, to, prompt })).data;
    const deadline = Date.now() + 8 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      let job: { status: 'pending' } | { status: 'error'; error: string } | ({ status: 'done' } & DietAdvice);
      try {
        job = (await api.get(`/optimize/${jobId}`)).data;
      } catch (err) {
        if ((err as { response?: unknown }).response) throw err;
        continue;
      }
      if (job.status === 'error') throw Object.assign(new Error(job.error), { response: { data: { error: job.error } } });
      if (job.status === 'done') return job as DietAdvice;
    }
    throw Object.assign(new Error('timeout'), { response: { data: { error: 'Die Analyse dauert länger als 8 Minuten. Läuft Ollama?' } } });
  },
};
