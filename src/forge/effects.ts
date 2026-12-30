import type { Condition } from "./conditions";

export const effects = {
  Захват: ["grappled", "restrained"],
  Схвачен: ["grappled"],
  Сбит: ["prone"],
  Опутан: ["restrained"],
  Паралич: ["paralyzed"],
  Испуг: ["frightened"],
  Оглушение: ["stunned"],
} satisfies Record<string, Condition[]>;
export type Effect = keyof typeof effects;
