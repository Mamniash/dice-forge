import assert from "node:assert/strict";
import test from "node:test";
import { actionNotation, actionRule, defense, forge, health, outcome, resolveAction, trialAction } from "../src/forge/trialRules";
import { parseNotation, evaluateNotation } from "../src/forge/notation";

test("Only marked formulas trigger the trial, with the correct kept d20", () => {
  for (const formula of ["1d20+7+0", "2d20kl1+7+0", "2d20kh1+7+0"]) {
    assert.equal(trialAction(formula), "hammer");
    const plan = parseNotation(formula);
    const faces = Object.fromEntries(plan.physical.map((d, i) => [d.id, [9, 20][i]]));
    const result = evaluateNotation(plan, "test", faces);
    assert.equal(result.totalValue, formula.includes("kh") ? 27 : 16);
  }
  assert.equal(trialAction("1d20+7"), undefined);
  assert.equal(trialAction("1d20+0+0"), "spray");
});

test("Fixed damage needs no extra dice and stays constant on a critical hit", () => {
  for (const [die, label] of [["1d20", "Обычная"], ["2d20kh1", "Преимущество"], ["2d20kl1", "Помеха"]]) {
    const rule = actionRule("Скорпион", die + "{" + label + ":1}+2")!;
    assert.equal(outcome(rule, 1, 3, 2), undefined);
    assert.equal(outcome(rule, 9, 11, 12), undefined);
    assert.equal(outcome(rule, 10, 12, 12), "1");
    const plan = parseNotation(outcome(rule, 20, 22, 30)!);
    assert.equal(plan.physical.length, 0);
    assert.equal(evaluateNotation(plan, "test", {}).totalValue, 1);
  }
  assert.throws(() => actionRule("Скорпион", "1d20{Обычная:0}+2"));
  assert.throws(() => actionRule("Скорпион", "1d20{Обычная:1000}+2"));
});

test("AC, natural rolls and poison saves", () => {
  assert.equal(defense("hammer", { [forge + "Z007"]: "16" }), 16);
  assert.equal(outcome("hammer", 9, 16, 16), "1d8+4");
  assert.equal(outcome("hammer", 1, 8, 8), undefined);
  assert.equal(outcome("hammer", 20, 27, 30), "1d8+4+8");
  assert.equal(defense("spray", { [forge + "Z025"]: "+5", [forge + "Z019"]: 14 }), 5);
  assert.equal(defense("spray", { [forge + "Z019"]: 9 }), -1);
  assert.equal(outcome("spray", 12, 17, 5), undefined);
  assert.equal(outcome("spray", 11, 16, 5), "2d12");
  assert.deepEqual(health(10, 4, 7), { hp: 7, temp: 0 });
  assert.deepEqual(health(10, 4, 3), { hp: 10, temp: 1 });
});

test("Distinct weapon and cantrip marks retain bonuses and add maximum dice values on a critical", () => {
  for (const [mark, action, damage, critical] of [
    ["+7-0", "club", "1d4+4", "1d4+4+4"],
    ["+9+0", "firebolt", "2d10", "2d10+20"],
    ["+9-0", "grasp", "2d8", "2d8+16"],
    ["+5+0", "crossbow", "1d8+2", "1d8+2+8"],
    ["+5-0", "dagger", "1d4+2", "1d4+2+4"],
  ] as const) {
    for (const dice of ["1d20", "2d20kl1", "2d20kh1"]) {
      assert.equal(trialAction(dice + mark), action);
      parseNotation(dice + mark);
    }
    assert.equal(outcome(action, 12, 17, 17), damage);
    assert.equal(outcome(action, 20, 25, 30), critical);
  }
});

test("Only the chosen actor and neutral marks enable automation", () => {
  assert.equal(resolveAction("Ашёт", "1d20+7+0")?.key, "hammer");
  assert.equal(resolveAction("Ашёт", "1d20+7-0")?.key, "club");
  assert.equal(resolveAction("Гон", "1d20+0+0")?.key, "spray");
  assert.equal(resolveAction("Гон", "1d20+7+0"), undefined);
  assert.equal(resolveAction("Ашёт", "1d20+7+(1d8+4)"), undefined);
  assert.equal(resolveAction("Ашёт", "1d20+7"), undefined);
});

test("Forge test formulas select the right action for each actor and keep the first roll to d20", () => {
  for (const [actor, notation, expected, total] of [
    ["Ашёт", "1d20{Молот}+7", "hammer", 17],
    ["Ашёт", "1d20{A01}+7", "hammer", 17],
    ["Ашёт", "2d20kh1{A01}+7", "hammer", 17],
    ["Ашёт", "1d20+7+1-1", "hammer", 17],
    ["Ашёт", "1d20+7+2-2", "club", 17],
    ["Гон", "1d20{Огненный-снаряд}+9", "firebolt", 19],
    ["Гон", "1d20{A01}+9", "firebolt", 19],
    ["Гон", "1d20{A02}+9", "grasp", 19],
    ["Гон", "1d20{ТЕЛ-17}", "spray", 10],
    ["Гон", "1d20{S01}", "spray", 10],
    ["Гон", "1d20+1-1", "spray", 10],
  ] as const) {
    assert.equal(resolveAction(actor, notation)?.key, expected);
    const plan = parseNotation(notation);
    assert.ok(plan.physical.every(die => die.type === "D20"));
    const faces = Object.fromEntries(plan.physical.map(die => [die.id, 10]));
    assert.equal(evaluateNotation(plan, "test", faces).totalValue, total);
  }
  assert.equal(resolveAction("Ашёт", "1d20{A01}+9"), undefined);
  assert.equal(resolveAction("Гон", "1d20+9"), undefined);
  assert.equal(resolveAction("Гон", "1d20{S02}"), undefined);
});

test("Self-contained formulas work independently of actor and preserve attack and critical damage", () => {
  for (const formula of ["1d20{1d8+4}+7", "2d20kh1{1d8+4}+7", "2d20kl1{1d8+4}+7"]) {
    const rule = actionRule("Любой персонаж", formula)!;
    assert.equal(outcome(rule, 9, 16, 16), "1d8+4");
    assert.equal(outcome(rule, 20, 27, 30), "1d8+4+8");
    assert.equal(outcome(rule, 1, 8, 8), undefined);
    assert.ok(parseNotation(formula).physical.every(die => die.type === "D20"));
  }
  const changed = actionRule("Переименованный герой", "1d20{2d6+3+1d4}+8")!;
  assert.equal(outcome(changed, 20, 28, 16), "2d6+3+1d4+16");
  assert.equal(actionRule("Гон", "1d20+9"), undefined);
  assert.equal(actionRule("Гон", "1d20{A02}+9")?.name, "Шокирующее прикосновение");
});

test("Inline saves read the target's modifier and use the written DC", () => {
  for (const [index, ability] of ["СИЛ", "ЛОВ", "ТЕЛ", "ИНТ", "МДР", "ХАР"].entries()) {
    const rule = actionRule("Монстр", "1d20{" + ability + "-17:2d12}")!;
    assert.equal(defense(rule, { [forge + "Z0" + (23 + index)]: "+3" }), 3);
    assert.equal(defense(rule, { [forge + "Z0" + (17 + index)]: 8 }), -1);
    assert.equal(outcome(rule, 14, 17, 3), undefined);
    assert.equal(outcome(rule, 13, 16, 3), "2d12");
  }
  for (const bad of ["1d20{0d8}+7", "1d20{1d8++4}+7", "1d20{ТЕЛ-17:2d12}+3", "1d20{ТЕЛ-0:2d12}"]) {
    assert.throws(() => actionRule("Монстр", bad));
  }
});

test("A critical fire bolt rolls two dice and adds the maximum of the second set", () => {
  const rule = actionRule("Гон", "1d20{2d10}+9")!;
  const plan = parseNotation(outcome(rule, 20, 29, 15)!);
  assert.deepEqual(plan.physical.map(die => die.type), ["D10", "D10"]);
  const faces = Object.fromEntries(plan.physical.map((die, index) => [die.id, [6, 9][index]]));
  assert.equal(evaluateNotation(plan, "critical", faces).totalValue, 35);
  assert.equal(outcome(rule, 19, 28, 15), "2d10");
  assert.equal(outcome("spray", 20, 15, -5), "2d12");
});

test("Forge button labels preserve the attack and save formulas", () => {
  for (const [label, dice] of [["Помеха", "2d20kl1"], ["Обычная", "1d20"], ["Преимущество", "2d20kh1"]]) {
    const formula = dice + "{1d8+4}+7";
    const button = label + ": " + formula;
    assert.equal(actionNotation(button), formula);
    assert.deepEqual(actionRule("Ашёт", button), actionRule("Ашёт", formula));
    assert.deepEqual(parseNotation(button).physical, parseNotation(formula).physical);
  }
  const save = "1d20{ТЕЛ-17:2d12}";
  assert.deepEqual(actionRule("Гон", "Спас: " + save), actionRule("Гон", save));
  assert.equal(actionRule("Гон", "Урон: 2d12"), undefined);
});

test("Forge labels inside braces preserve attack damage, advantage and critical hits", () => {
  for (const [label, dice] of [["Помеха", "2d20kl1"], ["Обычная", "1d20"], ["Преимущество", "2d20kh1"]]) {
    const button = dice + "{" + label + ":1d8+4}+7";
    const rule = actionRule("Ашёт", button)!;
    assert.equal(outcome(rule, 12, 19, 15), "1d8+4");
    assert.equal(outcome(rule, 20, 27, 15), "1d8+4+8");
    const plan = parseNotation(button);
    const result = evaluateNotation(plan, "test", Object.fromEntries(plan.physical.map((d, i) => [d.id, [9, 20][i]])));
    assert.equal(result.totalValue, label === "Преимущество" ? 27 : 16);
  }
});

test("Forge attack labels tolerate invisible separators and full-width punctuation", () => {
  const button = "1d20{Обычная\u200b：1d8+4}+7";
  assert.deepEqual(actionRule("Ашёт", button), actionRule("Ашёт", "1d20{1d8+4}+7"));
});

test("Champion critical range belongs to the formula and uses maximum extra damage", () => {
  const rule = actionRule("Кон Чен Ый", "1d20{Обычная:1d8+15:19}+3")!;
  assert.equal(outcome(rule, 19, 22, 30), "1d8+15+8");
  assert.equal(outcome(rule, 18, 21, 30), undefined);
  assert.equal(outcome(rule, 20, 23, 30), "1d8+15+8");
  assert.equal(outcome(rule, 1, 4, 1), undefined);
  assert.equal(outcome(actionRule("Ашёт", "1d20{Обычная:1d8+4}+7")!, 19, 26, 15), "1d8+4");
});

test("Save-only checks never roll damage, and a successful whisper deals half", () => {
  const stun = actionRule("Дон", "1d20{ТЕЛ-14:0}")!;
  assert.equal(outcome(stun, 1, 3, 2), undefined);
  assert.equal(outcome(stun, 20, 22, 2), undefined);
  const whisper = actionRule("Дон", "1d20{МДР-15:3d6:Половина}")!;
  assert.equal(outcome(whisper, 12, 14, 2), "3d6");
  const plan = parseNotation(outcome(whisper, 13, 15, 2)!);
  const faces = Object.fromEntries(plan.physical.map(die => [die.id, 3]));
  assert.equal(Math.floor(evaluateNotation(plan, "half", faces).totalValue), 4);
});
