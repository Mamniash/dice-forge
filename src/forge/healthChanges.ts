import type { Item } from "@owlbear-rodeo/sdk";
import { forge, stat } from "./trialRules";

type Token = Pick<Item, "id" | "visible" | "layer" | "metadata">;

export interface Health {
  hp: number;
  temp: number;
}

export interface HealthDelta {
  kind: "temp" | "hp";
  delta: number;
}

export function healthChanges<T extends Token>(previous: ReadonlyMap<string, Health>, items: T[]) {
  const current = new Map<string, Health>();
  const changes: { token: T; values: HealthDelta[] }[] = [];
  for (const token of items) {
    if (!token.visible || token.layer !== "CHARACTER") continue;
    const hp = stat(token.metadata[forge + "Z005"]);
    if (hp === undefined) continue;
    const temp = stat(token.metadata[forge + "Z042"] ?? 0) ?? 0;
    current.set(token.id, { hp, temp });
    const before = previous.get(token.id);
    if (!before) continue;

    const values: HealthDelta[] = [];
    if (temp !== before.temp) values.push({ kind: "temp", delta: temp - before.temp });
    if (hp !== before.hp) values.push({ kind: "hp", delta: hp - before.hp });
    if (values.length) changes.push({ token, values });
  }
  return { current, changes };
}

export function replaceHealthNumber<T extends { tokenId: string }>(active: T[], next: T) {
  return [...active.filter(entry => entry.tokenId !== next.tokenId), next];
}
