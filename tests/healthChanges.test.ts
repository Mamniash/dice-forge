import assert from "node:assert/strict";
import test from "node:test";
import { healthChanges, replaceHealthNumber } from "../src/forge/healthChanges";
import { forge, health } from "../src/forge/trialRules";

function token(id: string, hp: unknown, temp = 0) {
  return {
    id, layer: "CHARACTER" as const, visible: true,
    metadata: { [forge + "Z005"]: hp, [forge + "Z042"]: temp },
    position: { x: 0, y: 0 },
  };
}

test("Temporary HP changes and mixed hits show the actual amounts in order", () => {
  const initial = healthChanges(new Map(), [token("a", "10", 5), token("b", 3)]);
  assert.deepEqual(initial.changes, []);
  const moved = healthChanges(initial.current, [
    { ...token("a", 10, 2), position: { x: 20, y: 5 } }, token("b", 3),
  ]);
  assert.deepEqual(moved.changes.map(change => change.values), [[{ kind: "temp", delta: -3 }]]);
  const hit = health(10, 2, 9);
  const damage = healthChanges(moved.current, [token("a", hit.hp, hit.temp), token("b", 0)]);
  assert.deepEqual(damage.changes.map(change => change.values), [
    [{ kind: "temp", delta: -2 }, { kind: "hp", delta: -7 }],
    [{ kind: "hp", delta: -3 }],
  ]);
  const healed = healthChanges(damage.current, [token("a", 10), token("b", "3")]);
  assert.deepEqual(healed.changes.map(change => change.values), [
    [{ kind: "hp", delta: 7 }], [{ kind: "hp", delta: 3 }],
  ]);
});

test("Hidden, removed and newly initialized tokens do not replay old HP changes", () => {
  const initial = healthChanges(new Map(), [token("a", 10), token("b", 8)]);
  const hidden = healthChanges(initial.current, [{ ...token("a", 2), visible: false }, token("c", "")]);
  assert.deepEqual(hidden.changes, []);
  assert.equal(hidden.current.size, 0);
  assert.deepEqual(healthChanges(hidden.current, [token("a", 2), token("b", 1), token("c", 5)]).changes, []);
});

test("Healing replaces the previous damage on the same token only", () => {
  const first = [{ tokenId: "a", delta: -7 }, { tokenId: "b", delta: -4 }];
  const next = replaceHealthNumber(first, { tokenId: "a", delta: 3 });
  assert.deepEqual(next, [{ tokenId: "b", delta: -4 }, { tokenId: "a", delta: 3 }]);
});

test("Temporary HP alone, removal of the field and movement without a health change", () => {
  const initial = healthChanges(new Map(), [token("a", 10)]);
  const gained = healthChanges(initial.current, [token("a", 10, 5)]);
  assert.deepEqual(gained.changes[0].values, [{ kind: "temp", delta: 5 }]);
  const moved = healthChanges(gained.current, [{ ...token("a", "10", 5), position: { x: 1, y: 2 } }]);
  assert.deepEqual(moved.changes, []);
  const cleared = healthChanges(moved.current, [{ ...token("a", 10), metadata: { [forge + "Z005"]: 10 } }]);
  assert.deepEqual(cleared.changes[0].values, [{ kind: "temp", delta: -5 }]);
});
