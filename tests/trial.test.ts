import assert from "node:assert/strict";
import test from "node:test";
import { defense, forge, health, outcome, trialAction } from "../src/forge/trialRules";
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
