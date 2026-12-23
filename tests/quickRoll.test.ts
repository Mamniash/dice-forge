import assert from "node:assert/strict";
import test from "node:test";
import { poolNotation, updateSelection } from "../src/forge/quickRoll";
import { parseNotation } from "../src/forge/notation";

test("each dice type keeps its own count, advantage and bonus", () => {
  let pool = updateSelection({}, 20, { count: 1, keep: "high", bonus: 5 });
  pool = updateSelection(pool, 6, { count: 2, keep: "low", bonus: -2 });
  const formula = poolNotation(pool);
  assert.equal(formula, "2d20kh1+5+3d6kl2-2");
  assert.equal(parseNotation(formula).physical.length, 5);
  pool = updateSelection(pool, 20, { count: 0 });
  assert.equal(poolNotation(pool), "3d6kl2-2");
});

test("empty selections and bounds are handled without an invalid roll", () => {
  assert.equal(poolNotation({}), "");
  const pool = updateSelection({}, 4, { count: 80, bonus: 123 });
  assert.equal(poolNotation(pool), "50d4+99");
});

test("additional advantage dice and bounded explosions share one formula", () => {
  const pool = updateSelection({}, 20, { count: 1, keep: "high", extra: 2, explosions: 2, bonus: 4 });
  assert.equal(poolNotation(pool), "3d20!:2kh1+4");
  assert.equal(parseNotation(poolNotation(pool)).physical.length, 3);
});
