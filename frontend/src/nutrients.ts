import type { Nutrients } from './types';

export function sumNutrients(list: Nutrients[]): Nutrients {
  return list.reduce(
    (a, n) => ({
      calories: a.calories + n.calories,
      saltG: a.saltG + n.saltG,
      proteinG: a.proteinG + n.proteinG,
      carbsG: a.carbsG + n.carbsG,
      fatG: a.fatG + n.fatG,
    }),
    { calories: 0, saltG: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );
}

export function nutrientLine(n: Nutrients): string {
  const f = (v: number, d = 0) => v.toFixed(d).replace('.', ',');
  return `${f(n.calories)} kcal · Eiweiß ${f(n.proteinG, 1)} g · KH ${f(n.carbsG, 1)} g · Fett ${f(n.fatG, 1)} g · Salz ${f(n.saltG, 2)} g`;
}
