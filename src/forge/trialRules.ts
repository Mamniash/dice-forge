export const forge = "com.battle-system.forge/";

export function trialAction(notation: string) {
  const formula = notation.replace(/\s/g, "").toLowerCase();
  if (/^(1d20|2d20k[hl]1)\+7\+0$/.test(formula)) return "hammer";
  if (formula === "1d20+0+0") return "spray";
}

export function stat(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return;
  if (!/^[+-]?\d+$/.test(String(value).trim())) return;
  const number = Number(value);
  if (Number.isSafeInteger(number)) return number;
}

export function defense(action: "hammer" | "spray", metadata: Record<string, unknown>) {
  if (action === "hammer") return stat(metadata[forge + "Z007"]);
  const score = stat(metadata[forge + "Z019"]);
  return stat(metadata[forge + "Z025"]) ?? (score === undefined ? undefined : Math.floor((score - 10) / 2));
}

export function outcome(action: "hammer" | "spray", natural: number, total: number, defenseValue: number) {
  if (action === "spray") return total >= 17 ? undefined : "2d12";
  if (natural === 1) return;
  if (natural === 20) return "2d8+4";
  if (total >= defenseValue) return "1d8+4";
}

export function health(hp: number, temp: number, amount: number) {
  return { hp: Math.max(0, hp - Math.max(0, amount - temp)), temp: Math.max(0, temp - amount) };
}
