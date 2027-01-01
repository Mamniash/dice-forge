export type PhysicalType = "D4" | "D6" | "D8" | "D10" | "D12" | "D20" | "D100";
type KeepMode = "kh" | "kl" | "dh" | "dl";
type Operator = "+" | "-" | "*" | "/";

export const MAX_PHYSICAL_DICE = 100;
const MAX_ROWS = 100;
const MAX_INPUT_LENGTH = 4096;

export interface PhysicalDie {
  id: string;
  type: PhysicalType;
}

interface LogicalDie {
  id: string;
  physicalIds: string[];
}

interface Group {
  sides: number | "F";
  logicalDice: LogicalDie[];
  modifiers: ({ mode: KeepMode; count: number } | { mode: "explode"; count: number; compound: boolean; comparison?: string; threshold?: number })[];
  description?: string;
  diceModel?: string;
}

type Expression =
  | { kind: "number"; value: number }
  | { kind: "dice"; group: Group }
  | { kind: "negate"; expression: Expression }
  | { kind: "binary"; operator: Operator; left: Expression; right: Expression };

export interface RollPlan {
  d20Penalty?: number;
  notation: string;
  physical: PhysicalDie[];
  rows: { expression: Expression; label?: string; notation: string }[];
}

export function withD20Dice(plan: RollPlan, blessed: boolean, cursed: boolean): RollPlan {
  if (!blessed && !cursed) return plan;
  const physical = [...plan.physical];
  const hasD20 = (expr: Expression): boolean => {
    if (expr.kind === "dice") return expr.group.sides === 20;
    if (expr.kind === "binary") return hasD20(expr.left) || hasD20(expr.right);
    return expr.kind === "negate" && hasD20(expr.expression);
  };
  const rows = plan.rows.map(row => {
    if (!hasD20(row.expression)) return row;
    let { expression, notation } = row;
    for (const operator of ["+", "-"] as const) {
      if (operator === "+" ? !blessed : !cursed) continue;
      if (physical.length >= MAX_PHYSICAL_DICE) throw Error("Слишком много кубиков с учётом состояний");
      const id = "df-" + (physical.length + 1);
      physical.push({ id: id + "-0", type: "D4" });
      const group = { sides: 4, logicalDice: [{ id, physicalIds: [id + "-0"] }], modifiers: [] };
      expression = { kind: "binary", operator, left: expression, right: { kind: "dice", group } };
      notation += operator + "1d4";
    }
    return { ...row, expression, notation };
  });
  return { ...plan, physical, rows };
}

export interface DiceResult {
  diceId: string;
  rollId: string;
  diceType: string;
  value: number;
  kept: boolean;
}

export interface DiceGroup {
  diceType: string;
  dice: DiceResult[];
  total: number;
  description?: string;
  diceModel?: string;
  isNegative?: boolean;
}

export interface RollResult {
  rollId: string;
  diceNotation: string;
  totalValue: number;
  rollSummary: string;
  modifiers?: number[];
  groups: DiceGroup[];
}

export class NotationError extends Error {
  readonly position: number;
  constructor(message: string, position: number) {
    super(message);
    this.name = "NotationError";
    this.position = position;
  }
}

function rowsOf(input: string): { text: string; offset: number }[] {
  const rows: { text: string; offset: number }[] = [];
  let start = 0;
  let depth = 0;
  let inModel = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === "{") inModel = true;
    if (char === "}") inModel = false;
    if (inModel) continue;
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (depth < 0) throw new NotationError("Неожиданная закрывающая скобка", i);
    if (char === "," && depth === 0) {
      rows.push({ text: input.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  if (depth !== 0 || inModel) throw new NotationError("Не закрыта скобка", input.length);
  rows.push({ text: input.slice(start), offset: start });
  return rows;
}

class Parser {
  private pos = 0;
  private readonly text: string;
  private readonly offset: number;
  private readonly allocate: (count: number, sides: number | "F") => LogicalDie[];
  constructor(
    text: string,
    offset: number,
    allocate: (count: number, sides: number | "F") => LogicalDie[]
  ) { this.text = text; this.offset = offset; this.allocate = allocate; }

  private skip() {
    while (/\s/.test(this.text[this.pos] || "") && this.pos < this.text.length) this.pos++;
  }

  private fail(message: string): never {
    throw new NotationError(message, this.offset + this.pos);
  }

  private take(char: string): boolean {
    this.skip();
    if (this.text[this.pos] !== char) return false;
    this.pos++;
    return true;
  }

  parse(): Expression {
    const value = this.expression();
    this.skip();
    if (this.pos < this.text.length) this.fail(`Неожиданный символ ${this.text[this.pos]}`);
    return value;
  }

  private expression(): Expression {
    let left = this.product();
    while (true) {
      if (this.take("+")) left = { kind: "binary", operator: "+", left, right: this.product() };
      else if (this.take("-")) left = { kind: "binary", operator: "-", left, right: this.product() };
      else return left;
    }
  }

  private product(): Expression {
    let left = this.factor();
    while (true) {
      if (this.take("*")) left = { kind: "binary", operator: "*", left, right: this.factor() };
      else if (this.take("/")) left = { kind: "binary", operator: "/", left, right: this.factor() };
      else return left;
    }
  }

  private factor(): Expression {
    if (this.take("+")) return this.factor();
    if (this.take("-")) return { kind: "negate", expression: this.factor() };
    if (this.take("(")) {
      const expression = this.expression();
      if (!this.take(")")) this.fail("Ожидается закрывающая скобка");
      return expression;
    }
    this.skip();
    const rest = this.text.slice(this.pos);
    const dice = /^(\d*)d(\d+|%|f)/i.exec(rest);
    if (dice) {
      this.pos += dice[0].length;
      const count = dice[1] ? Number(dice[1]) : 1;
      const sides = dice[2].toUpperCase() === "F" ? "F" : dice[2] === "%" ? 100 : Number(dice[2]);
      if (!Number.isSafeInteger(count) || count < 1 || count > 100) this.fail("Количество кубиков должно быть от 1 до 100");
      if (sides !== "F" && (!Number.isSafeInteger(sides) || sides < 2 || sides > 1000)) this.fail("Недопустимое число граней");
      const modifiers: Group["modifiers"] = [];
      let description: string | undefined;
      let diceModel: string | undefined;
      while (true) {
        this.skip();
        const suffix = /^(kh|kl|dh|dl)(\d*)/i.exec(this.text.slice(this.pos));
        if (suffix) {
          this.pos += suffix[0].length;
          const amount = suffix[2] ? Number(suffix[2]) : 1;
          if (!Number.isSafeInteger(amount) || amount < 0 || amount > count) this.fail("Недопустимое количество сохраняемых кубиков");
          modifiers.push({ mode: suffix[1].toLowerCase() as KeepMode, count: amount });
        } else if (this.text[this.pos] === "!") {
          const explosion = /^(!{1,2})(?:(>=|<=|<>|>|<|=)?(\d+))?(?::(\d+))?/.exec(this.text.slice(this.pos))!;
          const amount = explosion[4] === undefined ? 10 : Number(explosion[4]);
          if (sides === "F" || amount < 1 || amount > 10 || (explosion[3] && Number(explosion[3]) > sides)) this.fail("Недопустимый взрывной бросок");
          this.pos += explosion[0].length;
          modifiers.push({ mode: "explode", count: amount, compound: explosion[1] === "!!", comparison: explosion[2], threshold: explosion[3] ? Number(explosion[3]) : undefined });
        } else if (this.take("{")) {
          const end = this.text.indexOf("}", this.pos);
          if (end < 0) this.fail("Не закрыто название кубиков");
          diceModel = this.text.slice(this.pos, end).trim();
          this.pos = end + 1;
        } else if (this.take("#")) {
          const label = /^[^+*/(),-]+/.exec(this.text.slice(this.pos));
          if (!label || !label[0].trim()) this.fail("Пустая подпись броска");
          description = label[0].trim();
          this.pos += label[0].length;
        } else break;
      }
      return { kind: "dice", group: { sides, logicalDice: this.allocate(count, sides), modifiers, description, diceModel } };
    }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(rest);
    if (number) {
      this.pos += number[0].length;
      return { kind: "number", value: Number(number[0]) };
    }
    return this.fail("Ожидается формула броска или число");
  }
}

export function parseNotation(notation: string): RollPlan {
  if (typeof notation !== "string" || notation.length > MAX_INPUT_LENGTH || !notation.trim()) {
    throw new NotationError("Пустая или слишком длинная формула", 0);
  }
  const physical: PhysicalDie[] = [];
  const rows: RollPlan["rows"] = [];
  let ids = 0;
  let logicalCount = 0;
  function allocate(count: number, sides: number | "F"): LogicalDie[] {
    logicalCount += count;
    if (logicalCount > MAX_PHYSICAL_DICE) throw new NotationError("Слишком много кубиков в одном запросе (максимум 100)", 0);
    let types: PhysicalType[] = [];
    if (sides === 100) types = ["D100", "D10"];
    else if (sides === 2 || sides === 3 || sides === "F") types = ["D6"];
    else if ([4, 6, 8, 10, 12, 20].includes(sides as number)) types = [`D${sides}` as PhysicalType];
    // An arbitrary die is rolled cryptographically, since the original tray has no mesh for it.
    const result = Array.from({ length: count }, () => {
      const id = `df-${++ids}`;
      const physicalIds = types.map((type, i) => {
        const physicalId = `${id}-${i}`;
        physical.push({ id: physicalId, type });
        return physicalId;
      });
      return { id, physicalIds };
    });
    if (physical.length > MAX_PHYSICAL_DICE) throw new NotationError("Слишком много физических кубиков (максимум 100)", 0);
    return result;
  }
  for (const row of rowsOf(notation)) {
    let text = row.text.trim();
    const repeat = /^(\d+)[#x](?=[\ddt(])/i.exec(text);
    const count = repeat ? Number(repeat[1]) : 1;
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_ROWS || rows.length + count > MAX_ROWS) {
      throw new NotationError("Слишком много отдельных бросков", row.offset);
    }
    if (repeat) text = text.slice(repeat[0].length);
    const prefix = /^[+-]?\s*(?:\d*d(?:\d+|%|f))/i.test(text) ? null : /^([^\d(][^:]+):\s*/.exec(text);
    const label = prefix?.[1].trim();
    if (prefix) text = text.slice(prefix[0].length);
    for (let i = 0; i < count; i++) {
      rows.push({ expression: new Parser(text, row.offset, allocate).parse(), label, notation: text });
    }
  }
  return { notation, rows, physical };
}

export function randomInteger(sides: number): number {
  const max = Math.floor(0x100000000 / sides) * sides;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= max);
  return buffer[0] % sides + 1;
}

function dieValue(die: LogicalDie, sides: number | "F", faces: Record<string, number>, random: (sides: number) => number): number {
  if (!die.physicalIds.length) return random(sides as number);
  const values = die.physicalIds.map((id) => {
    const value = faces[id];
    if (!Number.isSafeInteger(value)) throw new Error("Физический бросок не завершён");
    return value;
  });
  const first = values[0];
  if (sides === 100) {
    if (first < 0 || first > 90 || first % 10 || values[1] < 0 || values[1] > 9) throw new Error("Некорректная грань d100");
    return first + values[1] || 100;
  }
  if (sides === "F" || sides === 2 || sides === 3) {
    if (first < 1 || first > 6) throw new Error("Некорректная грань d6");
    if (sides === "F") return Math.ceil(first / 2) - 2;
    return Math.ceil(first / (6 / sides));
  }
  if (sides === 10 && first === 0) return 10;
  if (first < 1 || first > (sides as number)) throw new Error("Некорректная грань кубика");
  return first;
}

export function evaluateNotation(plan: RollPlan, rollId: string, faces: Record<string, number>, random = randomInteger): RollResult {
  const groups: DiceGroup[] = [];
  const modifiers: number[] = [];
  let additive = true;
  function evaluate(expression: Expression, sign = 1): number {
    if (expression.kind === "number") {
      if (expression.value) modifiers.push(sign * expression.value);
      return expression.value;
    }
    if (expression.kind === "negate") return -evaluate(expression.expression, -sign);
    if (expression.kind === "dice") {
      const { group } = expression;
      const diceType = group.sides === "F" ? "dF" : `d${group.sides}`;
      const dice = group.logicalDice.map((d): DiceResult => ({ diceId: d.id, rollId, diceType, value: dieValue(d, group.sides, faces, random), kept: true }));
      for (const modifier of group.modifiers) {
        if (modifier.mode === "explode") {
          const sides = group.sides as number;
          const threshold = modifier.threshold ?? sides;
          const triggers = (value: number) => {
            switch (modifier.comparison) {
              case ">": return value > threshold;
              case ">=": return value >= threshold;
              case "<": return value < threshold;
              case "<=": return value <= threshold;
              case "<>": return value !== threshold;
              default: return value === threshold;
            }
          };
          for (const die of dice.filter(item => item.kept)) {
            let value = die.value;
            for (let count = 0; count < modifier.count && triggers(value); count++) {
              value = random(sides);
              if (modifier.compound) die.value += value;
              else dice.push({ ...die, diceId: `${die.diceId}-e${count + 1}`, value });
            }
          }
          continue;
        }
        const high = modifier.mode.endsWith("h");
        const ordered = dice.filter((d) => d.kept).sort((a, b) => high ? b.value - a.value : a.value - b.value);
        const selected = new Set(ordered.slice(0, modifier.count));
        for (const die of ordered) if (modifier.mode.startsWith("k") ? !selected.has(die) : selected.has(die)) die.kept = false;
      }
      const total = dice.reduce((sum, d) => sum + (d.kept ? d.value : 0), 0);
      groups.push({ diceType, dice, total, description: group.description, diceModel: group.diceModel, isNegative: sign < 0 });
      return total;
    }
    if (expression.operator === "*" || expression.operator === "/") additive = false;
    const left = evaluate(expression.left, sign);
    const right = evaluate(expression.right, expression.operator === "-" ? -sign : sign);
    switch (expression.operator) {
      case "+": return left + right;
      case "-": return left - right;
      case "*": return left * right;
      case "/": return left / right;
    }
  }
  let totalValue = 0;
  const summaries = plan.rows.map((row) => {
    const start = groups.length;
    const rolled = evaluate(row.expression);
    const penalty = plan.d20Penalty && groups.slice(start).some(group => group.diceType === "d20")
      ? plan.d20Penalty : 0;
    if (penalty) modifiers.push(-penalty);
    const total = rolled - penalty;
    if (!Number.isFinite(total)) throw new Error("Некорректный результат вычисления");
    totalValue += total;
    const values = groups.slice(start).map((g) => `[${g.dice.map((d) => d.kept ? d.value : `(${d.value})`).join(", ")}]`).join(" ");
    return `${row.label ? `${row.label}: ` : ""}${row.notation}${penalty ? " − " + penalty : ""}${values ? ` ${values}` : ""} = ${total}`;
  });
  if (!Number.isFinite(totalValue)) throw new Error("Некорректный результат вычисления");
  return { rollId, diceNotation: plan.notation, totalValue, rollSummary: summaries.join(" | "), groups,
    ...(additive && modifiers.length ? { modifiers } : {}) };
}
