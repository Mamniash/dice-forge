export const SIDES = [20, 12, 10, 100, 8, 6, 4] as const;
export type Sides = typeof SIDES[number];
export type Keep = "normal" | "high" | "low";

export interface Selection {
  count: number;
  keep: Keep;
  bonus: number;
  extra: number;
  explosions: number;
}

export type Pool = Partial<Record<Sides, Selection>>;
export const emptySelection: Selection = { count: 0, keep: "normal", bonus: 0, extra: 0, explosions: 0 };

export function updateSelection(pool: Pool, sides: Sides, update: Partial<Selection>): Pool {
  const previous = pool[sides] || emptySelection;
  const selection = { ...previous, ...update };
  selection.count = Math.max(0, Math.min(50, selection.count));
  selection.bonus = Math.max(-99, Math.min(99, selection.bonus));
  selection.extra = selection.keep === "normal" ? 0 : Math.max(1, Math.min(10, selection.extra));
  selection.explosions = Math.max(0, Math.min(10, selection.explosions));
  if (!selection.count) {
    const next = { ...pool };
    delete next[sides];
    return next;
  }
  return { ...pool, [sides]: selection };
}

export function poolNotation(pool: Pool): string {
  return SIDES.flatMap(sides => {
    const die = pool[sides];
    if (!die?.count) return [];
    const extra = die.extra;
    const modifier = die.keep === "high" ? `kh${die.count}` : die.keep === "low" ? `kl${die.count}` : "";
    const bonus = die.bonus === 0 ? "" : die.bonus > 0 ? `+${die.bonus}` : String(die.bonus);
    const explosions = die.explosions ? `!:${die.explosions}` : "";
    return [`${die.count + extra}d${sides}${explosions}${modifier}${bonus}`];
  }).join("+").replace(/\+\-/g, "-");
}
