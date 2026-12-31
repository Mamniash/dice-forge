import type { Condition } from "./conditions";

export const effects = {
  Захват: ["grappled", "restrained"],
  Схвачен: ["grappled"],
  Сбит: ["prone"],
  Опутан: ["restrained"],
  Паралич: ["paralyzed"],
  Испуг: ["frightened"],
  Оглушение: ["stunned"],
  Отравлен: ["poisoned"],
  Ослеплён: ["blinded"],
  Очарован: ["charmed"],
  БезСознания: ["unconscious"],
  Недееспособен: ["incapacitated"],
  Окаменел: ["petrified"],
} satisfies Record<string, Condition[]>;
type Label = keyof typeof effects;
export type Effect = Label | `${Label}+${string}`;

export function parseEffect(value: string): Effect | undefined {
  const labels = value.split("+");
  if (!labels.every(label => Object.hasOwn(effects, label))) return;
  return [...new Set(labels)].sort().join("+") as Effect;
}

export function effectConditions(effect: Effect): Condition[] {
  const labels = effect.split("+") as Label[];
  return [...new Set(labels.flatMap(label => effects[label] ?? []))];
}
