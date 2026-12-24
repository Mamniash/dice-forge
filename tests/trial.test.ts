import assert from "node:assert/strict";
import test from "node:test";
import { defense, forge, health, outcome, resolveAction, splitAttack, trialAction } from "../src/forge/trialRules";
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

test("AC, natural rolls and poison saves", () => {
  assert.equal(defense("hammer", { [forge + "Z007"]: "16" }), 16);
  assert.equal(outcome("hammer", 9, 16, 16), "1d8+4");
  assert.equal(outcome("hammer", 1, 8, 8), undefined);
  assert.equal(outcome("hammer", 20, 27, 30), "2d8+4");
  assert.equal(defense("spray", { [forge + "Z025"]: "+5", [forge + "Z019"]: 14 }), 5);
  assert.equal(defense("spray", { [forge + "Z019"]: 9 }), -1);
  assert.equal(outcome("spray", 12, 17, 5), undefined);
  assert.equal(outcome("spray", 11, 16, 5), "2d12");
  assert.deepEqual(health(10, 4, 7), { hp: 7, temp: 0 });
  assert.deepEqual(health(10, 4, 3), { hp: 10, temp: 1 });
});

test("Distinct weapon and cantrip marks retain bonuses and double only dice on a critical", () => {
  for (const [mark, action, damage, critical] of [
    ["+7-0", "club", "1d4+4", "2d4+4"],
    ["+9+0", "firebolt", "2d10", "4d10"],
    ["+9-0", "grasp", "2d8", "4d8"],
    ["+5+0", "crossbow", "1d8+2", "2d8+2"],
    ["+5-0", "dagger", "1d4+2", "2d4+2"],
  ] as const) {
    for (const dice of ["1d20", "2d20kl1", "2d20kh1"]) {
      assert.equal(trialAction(dice + mark), action);
      parseNotation(dice + mark);
    }
    assert.equal(outcome(action, 12, 17, 17), damage);
    assert.equal(outcome(action, 20, 25, 30), critical);
  }
});

test("Separate hit and damage before rolling, even when Forge removes parentheses", () => {
  for (const raw of ["1d20+7+(1d8+4)", "1d20+7+1d8+4", "2d20kh1+7+(1d8+4)"]) {
    const { check, damage } = splitAttack(raw)!;
    assert.ok(parseNotation(check).physical.every(die => die.type === "D20"));
    assert.equal(outcome("hammer", 1, 8, 8, damage), undefined);
    assert.equal(outcome("hammer", 20, 27, 16, damage), "2d8+4");
  }
  assert.equal(outcome("spray", 1, 3, 2, splitAttack("1d20+(2d12)")!.damage), "2d12");
  assert.equal(splitAttack("1d20+7"), undefined);
});

test("Embedded damage works without a configured weapon and preserves ordinary rolls", () => {
  const action = resolveAction("Другой герой", "1d20+6+(2d6+3)")!;
  assert.equal(action.check, "1d20+6");
  assert.equal(outcome(action.key, 20, 26, 17, action.damage), "4d6+3");
  assert.equal(resolveAction("Ашёт", "1d20+7"), undefined);
  assert.equal(resolveAction("Гон", "1d20+(2d12)")?.key, "spray");
});
