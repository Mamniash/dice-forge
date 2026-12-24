export const forge = "com.battle-system.forge/";

export const actions = {
  hammer: { actor: "Ашёт", name: "Боевой молот", mark: "+7+0", dice: 1, sides: 8, bonus: 4 },
  club: { actor: "Ашёт", name: "Дубинка", mark: "+7-0", dice: 1, sides: 4, bonus: 4 },
  firebolt: { actor: "Гон", name: "Огненный снаряд", mark: "+9+0", dice: 2, sides: 10, bonus: 0 },
  grasp: { actor: "Гон", name: "Шокирующее прикосновение", mark: "+9-0", dice: 2, sides: 8, bonus: 0 },
  crossbow: { actor: "Гон", name: "Арбалет", mark: "+5+0", dice: 1, sides: 8, bonus: 2 },
  dagger: { actor: "Гон", name: "Кинжал", mark: "+5-0", dice: 1, sides: 4, bonus: 2 },
  spray: { actor: "Гон", name: "Ядовитые брызги", mark: "+0+0", dice: 2, sides: 12, bonus: 0 },
};
type Action = keyof typeof actions;
type Check = Action | "attack";
type Damage = { dice: number; sides: number; bonus: number };

export function splitAttack(notation: string) {
  const match = /^((?:1d20|2d20k[hl]1)(?:[+-]\d{1,2})?)\+(\(?)(\d{1,2}d(?:4|6|8|10|12)(?:[+-]\d{1,2})?)\)?$/
    .exec(notation.toLowerCase().replace(/\s/g, ""));
  if (!match || Boolean(match[2]) !== match[0].endsWith(")")) return;
  const [count, sides, bonus] = match[3].split(/d|(?=[+-])/).map(Number);
  if (!count || count > 20) return;
  return { check: match[1], damage: { dice: count, sides, bonus: bonus ?? 0 } };
}

export function resolveAction(actor: string, notation: string) {
  const inline = splitAttack(notation);
  if (!inline) {
    const key = trialAction(notation);
    if (!key || actions[key].actor !== actor) return;
    return { key, name: actions[key].name, damage: actions[key], check: notation };
  }
  const { dice, sides, bonus } = inline.damage;
  const key = (Object.keys(actions) as Action[]).find(k => {
    const row = actions[k];
    return row.actor === actor && row.sides === sides && row.dice === dice && row.bonus === bonus;
  });
  if (key) return { ...inline, key, name: actions[key].name };
  if (notation.includes("(") && inline.check !== "1d20") {
    return { ...inline, key: "attack" as const, name: "Атака" };
  }
}

export function trialAction(notation: string): Action | undefined {
  const formula = notation.replace(/\s/g, "").toLowerCase();
  if (formula === "1d20+0+0") return "spray";
  const mark = /^(?:1d20|2d20k[hl]1)([+-]\d+[+-]0)$/.exec(formula)?.[1];
  return (Object.keys(actions) as Action[]).find(key => key !== "spray" && actions[key].mark === mark);
}

export function stat(value: unknown): number | undefined {
  if (typeof value !== "string" && typeof value !== "number") return;
  if (!/^[+-]?\d+$/.test(String(value).trim())) return;
  const number = Number(value);
  if (Number.isSafeInteger(number)) return number;
}

export function defense(action: Check, metadata: Record<string, unknown>) {
  if (action !== "spray") return stat(metadata[forge + "Z007"]);
  const score = stat(metadata[forge + "Z019"]);
  return stat(metadata[forge + "Z025"]) ?? (score === undefined ? undefined : Math.floor((score - 10) / 2));
}

export function outcome(action: Check, natural: number, total: number, defenseValue: number, damage?: Damage) {
  if (action === "spray" ? total >= 17 : natural === 1 || (natural !== 20 && total < defenseValue)) return;
  if (!damage && action === "attack") return;
  const { dice, sides, bonus } = damage ?? actions[action as Action];
  const count = action !== "spray" && natural === 20 ? dice * 2 : dice;
  return count + "d" + sides + (bonus > 0 ? "+" + bonus : bonus || "");
}

export function health(hp: number, temp: number, amount: number) {
  return { hp: Math.max(0, hp - Math.max(0, amount - temp)), temp: Math.max(0, temp - amount) };
}
