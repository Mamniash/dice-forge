import assert from "node:assert/strict";
import test from "node:test";
import { applyTrial } from "../src/forge/trialConfirmation";
import { readConditions, toggleCondition } from "../src/forge/conditions";
import { forge } from "../src/forge/trialRules";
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

import { combatHistoryEntry, proposedDamage, type CombatEvent } from "../src/forge/combatHistory";

test("combat saves replace the matching raw roll in either message order", () => {
  const raw = entry("save", 1);
  const saves = combatHistoryEntry({ id: "save", kind: "saves", target: "everyone", timestamp: 2,
    ability: "dex", dc: 15, rows: [{ name: "Ашёт", total: 15, success: true }, { name: "Гон", total: 10, success: false }] })!;
  assert.equal(saves.total, 1);
  assert.equal(saves.notation, "ЛОВ");
  assert.equal(saves.summary, "ЛОВ");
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

test("A condition-only attack is shared and confirmed without touching HP", () => {
  const metadata = { [forge + "Z005"]: 20, [forge + "Z042"]: 3 };
  const attack: HistoryEntry = {
    ...entry("rug", 1), actionTarget: "Ашёт",
    action: { kind: "attack", status: "Попадание", effect: "Захват+Ослеплён" },
    trial: { hp: 20, temp: 3, targetId: "unit", effect: "Захват+Ослеплён" },
  };
  assert.ok(isPublicAction(publicAction(attack)));
  applyTrial(metadata, { ...attack, action: { ...attack.action!, decision: "cancelled" } });
  assert.deepEqual(readConditions(metadata), {});
  assert.equal(applyTrial(metadata, attack), 0);
  assert.deepEqual(readConditions(metadata), { grappled: ["rug"], restrained: ["rug"], blinded: ["rug"] });
  assert.equal(metadata[forge + "Z005"], 20);
  assert.equal(metadata[forge + "Z042"], 3);
});

test("A save-only confirmation changes the condition but never spends the d20 total as HP", () => {
  const metadata = { [forge + "Z005"]: 20, [forge + "Z042"]: 3 };
  const save: HistoryEntry = {
    ...entry("web", 1), actionTarget: "Ашёт",
    action: { kind: "save", status: "Провал", ability: "ЛОВ", effect: "Опутан" },
    trial: { hp: 20, temp: 3, targetId: "unit", effect: "Опутан", effectSource: "web" },
  };
  const shared = publicAction(save);
  assert.ok(isPublicAction(shared));
  assert.equal(shared.trial, undefined);
  assert.equal(shared.action?.effect, "Опутан");
  const legacy = { ...save, action: { ...save.action!, dc: 12 } };
  assert.equal(Object.hasOwn(publicAction(legacy).action!, "dc"), false);
  applyTrial(metadata, { ...save, action: { ...save.action!, decision: "cancelled" } });
  assert.deepEqual(readConditions(metadata), {});
  applyTrial(metadata, save);
  assert.deepEqual(readConditions(metadata), { restrained: ["web"] });
  assert.equal(metadata[forge + "Z005"], 20);
  assert.equal(metadata[forge + "Z042"], 3);
});

test("Damage and its condition are committed together after checking current HP", () => {
  const metadata = { [forge + "Z005"]: 20, [forge + "Z042"]: 3 };
  const damage: HistoryEntry = {
    ...entry("psychic", 2), actionTarget: "Ашёт", total: 10,
    action: { kind: "damage", status: "Урон", effect: "Оглушение", checkId: "save" },
    trial: { hp: 20, temp: 3, targetId: "unit", effect: "Оглушение", effectSource: "su" },
  };
  assert.throws(() => applyTrial({ ...metadata, [forge + "Z005"]: 19 }, damage));
  assert.deepEqual(readConditions(metadata), {});
  applyTrial(metadata, damage);
  assert.equal(metadata[forge + "Z005"], 13);
  assert.equal(metadata[forge + "Z042"], 0);
  assert.deepEqual(readConditions(metadata), { stunned: ["su"] });
  const result = publicAction({ ...damage, action: { ...damage.action!, decision: "applied" } });
  assert.equal(result.trial, undefined);
  assert.equal(mergeHistory([result], publicAction(damage))[0].action?.decision, "applied");
});

test("Successful repeat save removes only the confirmed source", () => {
  const metadata = { [forge + "Z005"]: 15 };
  toggleCondition(metadata, "stunned");
  const save: HistoryEntry = {
    ...entry("repeat", 3), actionTarget: "Ашёт",
    action: { kind: "save", status: "Успех", repeat: true, ability: "МДР",
      effect: "Оглушение", removeEffect: true },
    trial: { hp: 15, temp: 0, targetId: "unit", effect: "Оглушение", effectSource: "su", removeEffect: true },
  };
  applyTrial(metadata, { ...save, trial: { ...save.trial!, removeEffect: false } });
  assert.deepEqual(readConditions(metadata), { stunned: ["manual", "su"] });
  applyTrial(metadata, save);
  assert.deepEqual(readConditions(metadata), { stunned: ["manual"] });
  assert.equal(metadata[forge + "Z005"], 15);
});

test("Only concentration exposes its DC in public action cards", () => {
  const concentration: HistoryEntry = { ...entry("concentration", 1), actionTarget: "Дон",
    action: { kind: "concentration", status: "Успех", dc: 13 } };
  const shared = publicAction(concentration);
  assert.equal(shared.action?.dc, 13);
  assert.ok(isPublicAction(shared));
  assert.equal(isPublicAction({ ...shared, action: { ...shared.action, dc: 31 } }), false);
  assert.equal(publicAction({ ...concentration, action: { kind: "save", status: "Успех", dc: 13 } }).action?.dc, undefined);
});

test("Damage proposals are distinct from saves, never include HP and cannot reopen after a decision", () => {
  const event: CombatEvent = {
    id: "roll", kind: "saves", target: "everyone", timestamp: 100, ability: "dex",
    rows: [{ name: "Ашёт", total: 9, success: false }, { name: "Гон", total: 17, success: true }],
    proposal: [{ id: "a", amount: 8 }, { id: "b", amount: 4 }],
  };
  const save = combatHistoryEntry(event)!;
  const pending = proposedDamage(event, save, "Игрок")!;
  assert.equal(pending.id, "roll/damage");
  assert.deepEqual(pending.rows, [{ name: "Ашёт", damage: 8 }, { name: "Гон", damage: 4 }]);
  assert.equal(pending.proposal, undefined);
  const applied = combatHistoryEntry({ ...pending, decision: "applied" })!;
  assert.equal(mergeHistory([applied], combatHistoryEntry(pending)!)[0].combat?.decision, "applied");
  assert.equal(proposedDamage({ ...event, proposal: [{ id: "a", amount: 8 }, { id: "a", amount: 4 }] }, save, "GM"), undefined);
  assert.equal(proposedDamage({ ...event, proposal: [{ id: "a", amount: 0 }, { id: "b", amount: 0 }] }, save, "GM"), undefined);
});

test("Only failed saves receive the shared conditions, including when damage is zero", () => {
  const event: CombatEvent = {
    id: "web", kind: "saves", target: "everyone", timestamp: 1, ability: "dex",
    rows: [{ name: "Дон", total: 4, success: false }, { name: "Гон", total: 17, success: true }],
    proposal: [{ id: "a", amount: 0 }, { id: "b", amount: 0 }], effects: ["prone", "restrained"],
  };
  const pending = proposedDamage(event, combatHistoryEntry(event)!, "GM")!;
  const entry = combatHistoryEntry(pending)!;
  assert.equal(entry.name, "Подтвердить состояния");
  assert.deepEqual(entry.combat?.rows[0].effects, event.effects);
  assert.equal(entry.combat?.rows[1].effects, undefined);
  assert.equal(combatHistoryEntry({ ...event, effects: ["unknown"] }), undefined);
  assert.equal(combatHistoryEntry({ ...event, effects: ["exhaustionI", "exhaustionIII"] }), undefined);
  event.rows[0].success = true;
  assert.equal(proposedDamage(event, combatHistoryEntry(event)!, "GM"), undefined);
});
