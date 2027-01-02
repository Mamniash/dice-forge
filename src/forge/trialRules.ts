import { parseEffect, type Effect } from "./effects";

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

const abilities = ["СИЛ", "ЛОВ", "ТЕЛ", "ИНТ", "МДР", "ХАР"] as const;
type Ability = typeof abilities[number];
type Damage = { dice: number; sides: number; bonus: number };
type Rule = {
  name: string;
  damage: Damage[];
  fixedDamage?: number;
  save?: { ability: Ability; dc: number; half?: boolean };
  criticalAt?: number;
  reminder?: string;
  effect?: Effect;
  repeat?: boolean;
};

function parseDamage(text: string): Damage[] {
  const parts = text.split(/\+(?=\d+d)/i);
  const damage = parts.map(part => {
    const match = /^(\d+)d(4|6|8|10|12|20|100)([+-]\d+)?$/i.exec(part);
    if (!match) throw Error("Проверь урон в скобках. Пример 1d8+4");
    const dice = Number(match[1]);
    const bonus = Number(match[3] ?? 0);
    if (!dice || dice > 50 || Math.abs(bonus) > 999) throw Error("Проверь количество костей и бонус урона");
    return { dice, sides: Number(match[2]), bonus };
  });
  if (damage.reduce((sum, part) => sum + part.dice * (part.sides === 100 ? 2 : 1), 0) > 50) {
    throw Error("Слишком много костей урона для критического попадания");
  }
  return damage;
}

export function formulaRule(notation: string): Rule | undefined {
  const formula = notation.normalize("NFKC").replace(/[\s\u200B-\u200D\u2060]/g, "");
  let tag = /\{([^}]*)\}/.exec(formula)?.[1];
  if (!tag || !/^(?:\d|d\d|[а-яё]+[-:])/i.test(tag)) return;
  const match = /^(1d20|2d20k[hl]1)\{([^}]+)\}([+-]\d+)?$/i.exec(formula);
  if (!match) throw Error("Проверь формулу. Пример 1d20{1d8+4}+7");
  const repeat = tag.endsWith(":Повтор");
  if (repeat) tag = tag.slice(0, -":Повтор".length);
  const suffix = tag.split(":").pop()!;
  const effect = parseEffect(suffix);
  if (effect) tag = tag.slice(0, -suffix.length - 1);
  const save = /^([а-яё]+)-(\d+):(.+)$/i.exec(tag);
  if (repeat && (!save || !effect || save[3] !== "0")) {
    throw Error("Повторный спас требует состояния и нулевого урона");
  }
  if (!save) {
    const damage = tag.replace(/^(?:Помеха|Обычная|Преимущество):/i, "");
    // Forge can send a Cyrillic look-alike for the dice separator.
    const normalized = damage.replace(/(\d)[дД](?=\d)/g, "$1d");
    const improved = /:19$/.test(normalized);
    const fixed = /^[1-9]\d{0,2}$/.test(normalized) ? Number(normalized) : undefined;
    return {
      name: "Атака",
      effect,
      fixedDamage: fixed,
      damage: fixed || (normalized === "0" && effect) ? [] : parseDamage(normalized.replace(/:19$/, "")),
      criticalAt: improved ? 19 : 20,
    };
  }
  if (effect?.split("+").some(label => label === "Захват" || label === "Схвачен")) {
    throw Error("Для захвата нужна атака");
  }
  const ability = abilities.find(value => value === save[1].toUpperCase());
  const dc = Number(save[2]);
  if (!ability || dc < 1 || dc > 100 || match[3]) throw Error("Проверь спасбросок. Пример 1d20{ТЕЛ-17:2d12}");
  const half = /:Половина$/i.test(save[3]);
  const damage = save[3].replace(/:Половина$/i, "");
  return {
    name: "Спас " + ability + " · Сл " + dc,
    damage: damage === "0" && !half ? [] : parseDamage(damage),
    save: { ability, dc, half },
    effect, repeat,
  };
}

function legacyRule(key: Action): Rule {
  const { name, dice, sides, bonus } = actions[key];
  return {
    name, damage: [{ dice, sides, bonus }],
    save: key === "spray" ? { ability: "ТЕЛ", dc: 17 } : undefined,
    reminder: key === "grasp" ? "Без реакций до начала следующего хода цели" : undefined,
  };
}

export function actionNotation(notation: string) {
  return notation.replace(/^\s*(?:Помеха|Обычная|Преимущество|Спас)\s*:\s*/i, "");
}

export function actionRule(actor: string, notation: string): Rule | undefined {
  notation = actionNotation(notation);
  const legacy = resolveAction(actor, notation);
  return legacy ? legacyRule(legacy.key) : formulaRule(notation);
}

export function saveEffectSource(actor: string, rule: Rule) {
  return ["save", actor, rule.save?.ability, rule.save?.dc, rule.effect].join(":");
}

export function defense(action: Action | Rule, metadata: Record<string, unknown>) {
  const rule = typeof action === "string" ? legacyRule(action) : action;
  if (!rule.save) return stat(metadata[forge + "Z007"]);
  return saveModifier(rule.save.ability, metadata);
}

export function saveModifier(ability: Ability, metadata: Record<string, unknown>) {
  const index = abilities.indexOf(ability);
  const score = stat(metadata[forge + "Z0" + (17 + index)]);
  return stat(metadata[forge + "Z0" + (23 + index)]) ?? (score === undefined ? undefined : Math.floor((score - 10) / 2));
}

export function isCritical(rule: Rule, natural: number) {
  return !rule.save && natural >= (rule.criticalAt ?? 20);
}

export function attackHit(rule: Rule, natural: number, total: number, armor: number) {
  return natural !== 1 && (isCritical(rule, natural) || total >= armor);
}

export function outcome(action: Action | Rule, natural: number, total: number, defenseValue: number) {
  const rule = typeof action === "string" ? legacyRule(action) : action;
  const critical = isCritical(rule, natural);
  const success = rule.save && total >= rule.save.dc;
  if (rule.fixedDamage !== undefined) {
    return attackHit(rule, natural, total, defenseValue) ? String(rule.fixedDamage) : undefined;
  }
  if (!rule.damage.length || (success && !rule.save?.half)) return;
  if (!rule.save && !attackHit(rule, natural, total, defenseValue)) return;
  const rolled = rule.damage.map(({ dice, sides, bonus }) =>
    dice + "d" + sides + (bonus > 0 ? "+" + bonus : bonus || "")
  ).join("+");
  if (success) return "(" + rolled + ")/2";
  if (!critical) return rolled;
  const maximum = rule.damage.reduce((sum, { dice, sides }) => sum + dice * sides, 0);
  return rolled + "+" + maximum;
}

export function health(hp: number, temp: number, amount: number) {
  return { hp: Math.max(0, hp - Math.max(0, amount - temp)), temp: Math.max(0, temp - amount) };
}
