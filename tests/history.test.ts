import assert from "node:assert/strict";
import test from "node:test";
import { HistoryEntry, isHistoryEntry, isPublicAction, mergeHistory, publicAction } from "../src/forge/history";

const entry = (id: string, timestamp: number): HistoryEntry => ({ id, name: "Player", notation: "2d20kh1+5", total: 17,
  summary: "2d20kh1+5 [(2), 12] = 17", target: "everyone", timestamp });

test("the history keeps a single entry per roll and the most recent 100 results", () => {
  const entries = Array.from({ length: 100 }, (_, index) => entry(String(index), index));
  const latest = mergeHistory(entries, entry("99", 101));
  assert.equal(latest.length, 100);
  assert.equal(latest[0].timestamp, 101);
  assert.equal(latest.filter(item => item.id === "99").length, 1);
  assert.equal(mergeHistory(latest, entry("new", 102)).at(-1)?.id, "1");
});

test("only well-formed history entries are accepted from the room", () => {
  assert.ok(isHistoryEntry(entry("one", 1)));
  assert.equal(isHistoryEntry({ ...entry("one", 1), total: Infinity }), false);
  assert.equal(isHistoryEntry({ ...entry("one", 1), target: "unknown" }), false);
});

import { combatHistoryEntry } from "../src/forge/combatHistory";

test("combat saves replace the matching raw roll in either message order", () => {
  const raw = entry("save", 1);
  const saves = combatHistoryEntry({ id: "save", kind: "saves", target: "everyone", timestamp: 2,
    ability: "dex", dc: 15, rows: [{ name: "Ашёт", total: 15, success: true }, { name: "Гон", total: 10, success: false }] })!;
  assert.equal(saves.total, 1);
  assert.equal(saves.combat?.rows.length, 2);
  assert.equal(mergeHistory([raw], saves)[0].combat?.kind, "saves");
  assert.equal(mergeHistory([saves], raw)[0].combat?.kind, "saves");
  assert.equal(isHistoryEntry(saves), false);
});

test("only valid combat rows enter the history and remote saves need no DC", () => {
  const event = { id: "save", kind: "saves", target: "everyone", timestamp: 2, ability: "wis", rows: [{ name: "Hero", total: 15, success: true }] };
  assert.ok(combatHistoryEntry(event));
  assert.equal(combatHistoryEntry({ ...event, dc: 20 }), undefined);
  assert.equal(combatHistoryEntry({ ...event, rows: [null] }), undefined);
  const damage = combatHistoryEntry({ ...event, kind: "damage", rows: [{ name: "A", damage: 8 }, { name: "B", damage: 10 }] });
  assert.equal(damage?.total, 18);
  assert.equal(combatHistoryEntry({ ...event, kind: "undo", rows: [{ name: "A", damage: -1 }] }), undefined);
});

test("combat records retain dice and modifiers and discard hit changes", () => {
  const saves = combatHistoryEntry({ id: "save", kind: "saves", target: "everyone", timestamp: 2, ability: "dex", dc: 15,
    rows: [{ name: "Hero", total: 17, success: true, dice: [14, 5], modifier: 3 }] });
  assert.deepEqual(saves?.combat?.rows[0].dice, [14, 5]);
  const damage = combatHistoryEntry({ id: "damage", kind: "damage", target: "self", timestamp: 3,
    rows: [{ name: "Hero", damage: 8, health: { hpBefore: 30, hpAfter: 25, tempBefore: 3, tempAfter: 0 } }] });
  assert.deepEqual(damage?.combat?.rows[0], { name: "Hero", damage: 8 });
});

test("An attack keeps its dice, then adds damage and a decision without leaking target health", () => {
  const check: HistoryEntry = {
    ...entry("attack", 12), actionTarget: "Гоблин",
    groups: [{ type: "d20", values: [[2, false], [12, true]], total: 12 }],
    action: { status: "Попадание" },
  };
  const damage: HistoryEntry = {
    ...check, action: { status: "Попадание", damage: { total: 9, groups: [{ type: "d8", values: [[5, true]], total: 5 }] } },
    trial: { hp: 40, temp: 3, targetId: "unit" },
  };
  const open = publicAction(damage);
  assert.ok(isPublicAction(open));
  assert.equal(open.trial, undefined);
  assert.equal(isPublicAction(damage), false);
  assert.equal(isPublicAction({ ...open, target: "self" }), false);
  const updated = mergeHistory(mergeHistory([], check), damage);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].total, 17);
  assert.equal(updated[0].action?.damage?.total, 9);
  assert.deepEqual(mergeHistory(updated, check), updated);
  for (const decision of ["applied", "cancelled"] as const) {
    const final = publicAction({ ...damage, action: { ...damage.action!, decision } });
    assert.deepEqual(mergeHistory([final], open), [final]);
    assert.deepEqual(final.groups, check.groups);
  }
});

test("An attack and its damage stay separate when a GM confirms or cancels", () => {
  const check: HistoryEntry = {
    ...entry("check", 10), actionTarget: "Гоблин", action: { status: "Попадание" },
  };
  const damage: HistoryEntry = {
    ...entry("damage", 12), actionTarget: "Гоблин", total: 9, notation: "1d8+4",
    groups: [{ type: "d8", values: [[5, true]], total: 5 }],
    action: { status: "Урон", checkId: check.id },
    trial: { hp: 40, temp: 3, targetId: "unit" },
  };
  const open = publicAction(damage);
  assert.ok(isPublicAction(open));
  assert.equal(open.trial, undefined);
  assert.equal(isPublicAction(damage), false);
  for (const decision of ["applied", "cancelled"] as const) {
    const final = publicAction({ ...damage, action: { ...damage.action!, decision } });
    const updated = mergeHistory(mergeHistory([check], open), final);
    assert.deepEqual(updated, [final, check]);
    assert.deepEqual(mergeHistory(updated, open), updated);
    assert.deepEqual(mergeHistory([final], check), updated);
  }
});
