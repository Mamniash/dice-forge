import assert from "node:assert/strict";
import test from "node:test";
import { applyEffect, conditionIds, readConditions, syncHeroConditions, toggleCondition } from "../src/forge/conditions";
import { actionRule, forge, health, outcome } from "../src/forge/trialRules";
import { parseNotation } from "../src/forge/notation";

test("Manual conditions toggle independently, retaining Forge data", () => {
  const metadata = { [forge + "Z005"]: 12 };
  for (const id of conditionIds) toggleCondition(metadata, id);
  assert.deepEqual(Object.keys(readConditions(metadata)), conditionIds);
  for (const id of conditionIds) toggleCondition(metadata, id);
  assert.deepEqual(metadata, { [forge + "Z005"]: 12 });
});

test("Crocodile attack labels retain damage and apply the pair only when confirmed", () => {
  for (const prefix of ["1d20{Обычная", "2d20kh1{Преимущество", "2d20kl1{Помеха"]) {
    const formula = prefix + ":3d10+5:Захват}+8";
    assert.equal(parseNotation(formula).physical.length, prefix.startsWith("1") ? 1 : 2);
    const rule = actionRule("Гигантский крокодил", formula)!;
    assert.equal(outcome(rule, 1, 9, 8), undefined);
    assert.equal(outcome(rule, 15, 23, 23), "3d10+5");
    assert.equal(outcome(rule, 20, 28, 29), "3d10+5+30");
    const metadata = {};
    assert.equal(rule.effect, "Захват");
    applyEffect(metadata, rule.effect!, "bite");
    applyEffect(metadata, rule.effect!, "bite");
    assert.deepEqual(readConditions(metadata), { grappled: ["bite"], restrained: ["bite"] });
  }
});

test("Save-only formulas keep their DC and do not roll damage", () => {
  for (const [notation, effect, dc] of [
    ["1d20{СИЛ-16:0:Сбит}", "Сбит", 16],
    ["1d20{ТЕЛ-14:0:Оглушение}", "Оглушение", 14],
  ] as const) {
    const rule = actionRule("GM", notation)!;
    assert.equal(rule.save?.dc, dc);
    assert.equal(rule.effect, effect);
    assert.equal(outcome(rule, 1, 1, 1), undefined);
    assert.equal(parseNotation(notation).physical.length, 1);
  }
  assert.throws(() => actionRule("GM", "1d20{1d8:Сбит}+8"));
  assert.throws(() => actionRule("GM", "1d20{СИЛ-16:0:Захват}"));
});

test("Hero falls only on crossing zero, healing removes only automatic unconsciousness", () => {
  const metadata = { [forge + "name"]: "Дон", [forge + "Z005"]: 0 };
  syncHeroConditions(metadata);
  assert.deepEqual(readConditions(metadata), {});
  metadata[forge + "Z005"] = health(5, 8, 8).hp;
  syncHeroConditions(metadata, 5);
  assert.deepEqual(readConditions(metadata), {});
  applyEffect(metadata, "Сбит", "tail");
  metadata[forge + "Z005"] = health(5, 8, 13).hp;
  syncHeroConditions(metadata, 5);
  assert.deepEqual(readConditions(metadata), { unconscious: ["zero-hp"], prone: ["tail", "zero-hp"] });
  metadata[forge + "Z005"] = 1;
  syncHeroConditions(metadata, 0);
  assert.deepEqual(readConditions(metadata), { prone: ["tail", "zero-hp"] });
  toggleCondition(metadata, "unconscious");
  metadata[forge + "Z005"] = 0;
  syncHeroConditions(metadata, 1);
  metadata[forge + "Z005"] = 1;
  syncHeroConditions(metadata, 0);
  assert.deepEqual(readConditions(metadata).unconscious, ["manual"]);
  const monster = { [forge + "name"]: "Зомби", [forge + "Z005"]: 0 };
  syncHeroConditions(monster, 1);
  assert.deepEqual(readConditions(monster), {});
});
