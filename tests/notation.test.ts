import { actorMetadata, withRollConditions } from "../src/forge/forgeRoll";
import { toggleCondition } from "../src/forge/conditions";
import { forge } from "../src/forge/trialRules";
import type { Item } from "@owlbear-rodeo/sdk";
import assert from "node:assert/strict";
import test from "node:test";
import { parseNotation, evaluateNotation } from "../src/forge/notation";
import { attachCheck, criticalDice, decodeVisual, encodeThrows, encodeTransforms, type VisualMessage } from "../src/forge/visual";

function roll(notation: string, values: number[]) {
  const plan = parseNotation(notation);
  assert.equal(plan.physical.length, values.length);
  return evaluateNotation(plan, "roll", Object.fromEntries(plan.physical.map((die, i) => [die.id, values[i]])));
}

test("Forge rolls and advantages keep the correct physical dice", () => {
  const result = roll("2d20kh1+7", [3, 17]);
  assert.equal(result.totalValue, 24);
  assert.deepEqual(result.groups[0].dice.map(d => d.kept), [false, true]);
  assert.equal(result.groups[0].total, 17);
  assert.equal(roll("2d20kl1-1", [18, 5]).totalValue, 4);
  assert.equal(roll("1d6+4", [6]).totalValue, 10);
});

test("Combat Helper batch saves return labels and unmodified individual group totals", () => {
  const result = roll("2d20kh1#FC0+2, 2d20kl1#FC1-1, 1d20#FC2+5", [2, 19, 4, 18, 11]);
  assert.deepEqual(result.groups.map(g => [g.description, g.diceType, g.total]), [["FC0", "d20", 19], ["FC1", "d20", 4], ["FC2", "d20", 11]]);
  assert.deepEqual(result.groups.map((g, i) => g.total + [2, -1, 5][i]), [21, 3, 16]);
  assert.equal(result.totalValue, 40);
});

test("multi-group arithmetic, parentheses, drop, repeat, d100 and d2/d3", () => {
  assert.equal(roll("2*(3d6dl1+2)-1d4", [1, 4, 5, 3]).totalValue, 19);
  assert.equal(roll("3#1d6", [1, 2, 3]).totalValue, 6);
  assert.equal(roll("1d100", [0, 0]).totalValue, 100);
  assert.equal(roll("1d100", [70, 5]).totalValue, 75);
  assert.equal(roll("1d10", [0]).totalValue, 10);
  assert.equal(roll("1d2+1d3", [6, 3]).totalValue, 4);
  assert.equal(roll("3d6{Red} # Fire+2d6{White} # Ice", [1, 3, 6, 2, 3]).groups[0].description, "Fire");
});

test("bad requests fail without a fake result", () => {
  assert.throws(() => parseNotation("1d20+garbage"));
  assert.throws(() => parseNotation("101d20"));
  assert.throws(() => parseNotation("51d100"));
  assert.throws(() => parseNotation("2d20kh3"));
  assert.throws(() => parseNotation("1d20,"));
  assert.throws(() => evaluateNotation(parseNotation("1d20"), "id", {}), /не завершён/);
  assert.throws(() => evaluateNotation(parseNotation("1d6/0"), "id", { "df-1-0": 3 }), /Некорректный/);
});

test("bounded explosion rolls and compound values are calculated correctly", () => {
  function explode(notation: string, values: number[], extra: number[]) {
    const plan = parseNotation(notation);
    return evaluateNotation(plan, "explode", Object.fromEntries(plan.physical.map((die, index) => [die.id, values[index]])), () => extra.shift()!);
  }
  const result = explode("1d6!:2+2", [6], [6, 3]);
  assert.equal(result.totalValue, 17);
  assert.deepEqual(result.groups[0].dice.map(die => die.value), [6, 6, 3]);
  assert.equal(explode("2d6!!:1kh1", [6, 5], [2]).totalValue, 8);
  assert.equal(explode("d6!:1", [6], [6]).totalValue, 12);
});

test("critical effects follow kept natural d20 faces, including separate batch rolls", () => {
  const plan = parseNotation("2d20kh1+5, 2d20kl1-1, 1d6, 1d20");
  const faces = Object.fromEntries(plan.physical.map((die, index) => [die.id, [1, 20, 1, 20, 6, 19][index]]));
  const result = evaluateNotation(plan, "critical", faces);
  assert.deepEqual(criticalDice(result, plan.physical, faces), [
    { id: plan.physical[1].id, value: 20 },
    { id: plan.physical[2].id, value: 1 },
  ]);
});

test("Damage carries only the matching settled check with the same visibility", () => {
  const position = { x: 0.3, y: 0.1, z: -0.5 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const velocity = { x: 0, y: 0, z: 0 };
  const dice = parseNotation("1d20").physical;
  const id = dice[0].id;
  const check: VisualMessage = {
    id: "attack", name: "Ашёт", style: "IRON", dice, check: true, private: false,
    throws: encodeThrows(dice, { [id]: { position, rotation, linearVelocity: velocity, angularVelocity: velocity } }),
    transforms: encodeTransforms(dice, { [id]: { position, rotation } }), total: 17,
  };
  const damage = { ...check, id: "damage", check: undefined, transforms: undefined, total: undefined };
  const paired = attachCheck(damage, "attack", check);
  assert.equal(paired.previous, check);
  assert.equal(decodeVisual(paired).transforms, undefined);
  assert.equal(decodeVisual(paired.previous!).transforms?.[id].position.z, -0.5);
  assert.equal(attachCheck(damage, "other", check).previous, undefined);
  assert.equal(attachCheck(damage, "attack", { ...check, private: true }).previous, undefined);
  assert.equal(attachCheck(damage, "attack", { ...check, transforms: undefined }).previous, undefined);
  assert.throws(() => decodeVisual({ ...paired, private: true }));
});

test("Opposite modifiers remain visible when they cancel", () => {
  const metadata = {};
  toggleCondition(metadata, "exhaustionIV");
  const plan = withRollConditions(parseNotation("1d20+8"), metadata);
  const result = evaluateNotation(plan, "roll", { "df-1-0": 13 });
  assert.equal(result.totalValue, 13);
  assert.deepEqual(result.modifiers, [8, -8]);
  assert.deepEqual(roll("1d8+4-2", [5]).modifiers, [4, -2]);
});

test("Forge d20 penalties affect the check only, preserving natural faces and damage", () => {
  const actor = { [forge + "name"]: "Ашёт" };
  const target = { [forge + "name"]: "Гон" };
  toggleCondition(actor, "exhaustionII");
  toggleCondition(target, "exhaustionV");
  const items = [{ id: "a", metadata: actor, layer: "CHARACTER" }, { id: "b", metadata: target, layer: "CHARACTER" }] as Item[];
  const source = actorMetadata(items, "Ашёт", ["b"], "2d20kh1+7");
  assert.equal(source, actor);
  const plan = parseNotation("2d20kh1+7, 1d8+4, 2d20kl1+2");
  const faces = Object.fromEntries(plan.physical.map((d, i) => [d.id, [3, 20, 6, 12, 4][i]]));
  const result = evaluateNotation(withRollConditions(plan, source), "roll", faces);
  assert.equal(result.totalValue, 23 + 10 + 2);
  assert.deepEqual(result.groups.map(g => g.total), [20, 6, 4]);
  assert.equal(evaluateNotation(plan, "manual", faces).totalValue, 43);
  assert.equal(evaluateNotation(withRollConditions(parseNotation("1d20+2"), target), "save", { "df-1-0": 8 }).totalValue, 0);
});

test("Bless and bane roll separately once after advantage, excluding checks and damage", () => {
  const metadata = {};
  toggleCondition(metadata, "blessed");
  toggleCondition(metadata, "cursed");
  toggleCondition(metadata, "exhaustionI");
  const base = parseNotation("2d20kh1+7,1d8");
  const plan = withRollConditions(base, metadata);
  assert.deepEqual(plan.physical.map(d => d.type), ["D20", "D20", "D8", "D4", "D4"]);
  const result = evaluateNotation(plan, "roll", { "df-1-0": 3, "df-2-0": 20, "df-3-0": 5, "df-4-0": 4, "df-5-0": 1 });
  assert.equal(result.totalValue, 33);
  assert.equal(result.groups[2].isNegative, true);
  assert.equal(withRollConditions(base, metadata, false).physical.length, 3);
  assert.equal(base.physical.length, 3);
});

test("Identical actors with different exhaustion need an explicit selection", () => {
  const name = "Гигантский Скорпион";
  const first = { [forge + "name"]: name };
  const second = { [forge + "name"]: name };
  toggleCondition(first, "exhaustionI");
  const items = [{ id: "a", metadata: first, layer: "CHARACTER" }, { id: "b", metadata: second, layer: "CHARACTER" }] as Item[];
  assert.throws(() => actorMetadata(items, name, [], "1d20+4"), /Выдели/);
  assert.equal(actorMetadata(items, name, ["b"], "1d20+4"), second);
});
