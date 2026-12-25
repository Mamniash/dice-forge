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

// Forge sends the actor and notation, but omits the action name. Codes are
// scoped to a card, so two characters can both use A01.
const testMarks: Partial<Record<Action, string[]>> = {
  hammer: ["{молот}+7", "{a01}+7", "+7+1-1"],
  club: ["+7+2-2"],
  firebolt: ["{огненный-снаряд}+9", "{a01}+9"],
  grasp: ["{a02}+9"],
  spray: ["{тел-17}", "{s01}", "+1-1"],
};

export function resolveAction(actor: string, notation: string) {
  const formula = notation.replace(/\s/g, "").toLowerCase();
  const suffix = /^(?:1d20|2d20k[hl]1)(.+)$/.exec(formula)?.[1];
  const key = trialAction(formula) ?? (Object.keys(actions) as Action[]).find(action =>
    actions[action].actor === actor && suffix && testMarks[action]?.includes(suffix)
  );
  if (!key || actions[key].actor !== actor) return;
  return { key, name: actions[key].name };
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

export function defense(action: Action, metadata: Record<string, unknown>) {
  if (action !== "spray") return stat(metadata[forge + "Z007"]);
  const score = stat(metadata[forge + "Z019"]);
  return stat(metadata[forge + "Z025"]) ?? (score === undefined ? undefined : Math.floor((score - 10) / 2));
}

export function outcome(action: Action, natural: number, total: number, defenseValue: number) {
  if (action === "spray" ? total >= 17 : natural === 1 || (natural !== 20 && total < defenseValue)) return;
  const { dice, sides, bonus } = actions[action];
  const count = action !== "spray" && natural === 20 ? dice * 2 : dice;
  return count + "d" + sides + (bonus > 0 ? "+" + bonus : bonus || "");
}

export function health(hp: number, temp: number, amount: number) {
  return { hp: Math.max(0, hp - Math.max(0, amount - temp)), temp: Math.max(0, temp - amount) };
}
