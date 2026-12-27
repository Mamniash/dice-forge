import assert from "node:assert/strict";
import test from "node:test";
import { healthChanges, healthMotion } from "../src/forge/healthChanges";
import { forge, health } from "../src/forge/trialRules";

function token(id: string, hp: unknown, temp = 0) {
  return {
    id, layer: "CHARACTER" as const, visible: true,
    metadata: { [forge + "Z005"]: hp, [forge + "Z042"]: temp },
    position: { x: 0, y: 0 },
  };
}

test("Only actual current HP changes produce numbers, including a return from zero", () => {
  const initial = healthChanges(new Map(), [token("a", "10", 5), token("b", 3)]);
  assert.deepEqual(initial.changes, []);
  const moved = healthChanges(initial.current, [
    { ...token("a", 10, 2), position: { x: 20, y: 5 } }, token("b", 3),
  ]);
  assert.deepEqual(moved.changes, []);
  const hit = health(10, 2, 9);
  const damage = healthChanges(moved.current, [token("a", hit.hp, hit.temp), token("b", 0)]);
  assert.deepEqual(damage.changes.map(change => change.delta), [-7, -3]);
  const healed = healthChanges(damage.current, [token("a", 10), token("b", "3")]);
  assert.deepEqual(healed.changes.map(change => change.delta), [7, 3]);
});

test("Hidden, removed and newly initialized tokens do not replay old HP changes", () => {
  const initial = healthChanges(new Map(), [token("a", 10), token("b", 8)]);
  const hidden = healthChanges(initial.current, [{ ...token("a", 2), visible: false }, token("c", "")]);
  assert.deepEqual(hidden.changes, []);
  assert.equal(hidden.current.size, 0);
  assert.deepEqual(healthChanges(hidden.current, [token("a", 2), token("b", 1), token("c", 5)]).changes, []);
});

test("HP numbers travel in grid units on a fixed clock, with a final fade", () => {
  for (const dpi of [100, 150, 200]) {
    const halfway = healthMotion(750, dpi)!;
    assert.equal(halfway.rise / dpi, 0.325);
    assert.equal(halfway.opacity, 1);
    assert.equal(healthMotion(750, dpi, true)!.rise, 0);
    assert.ok(healthMotion(1350, dpi)!.opacity < 0.3);
    assert.equal(healthMotion(1500, dpi), undefined);
  }
});
