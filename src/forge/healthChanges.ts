import type { Item } from "@owlbear-rodeo/sdk";
import { forge, stat } from "./trialRules";

type Token = Pick<Item, "id" | "visible" | "layer" | "metadata">;

export function healthChanges<T extends Token>(previous: ReadonlyMap<string, number>, items: T[]) {
  const current = new Map<string, number>();
  const changes: { token: T; delta: number }[] = [];
  for (const token of items) {
    if (!token.visible || token.layer !== "CHARACTER") continue;
    const hp = stat(token.metadata[forge + "Z005"]);
    if (hp === undefined) continue;
    current.set(token.id, hp);
    const before = previous.get(token.id);
    if (before !== undefined && before !== hp) changes.push({ token, delta: hp - before });
  }
  return { current, changes };
}

export function healthMotion(elapsed: number, dpi: number, reducedMotion = false) {
  const progress = Math.max(0, elapsed / 1500);
  if (progress >= 1) return;
  return {
    rise: reducedMotion ? 0 : dpi * 0.65 * progress,
    opacity: Math.min(1, (1 - progress) / 0.35),
  };
}
