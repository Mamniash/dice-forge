import type { Image } from "@owlbear-rodeo/sdk";
import { badgeAt, conditionLayout, displayedBadges, visibleBadges, badgeKey } from "../src/forge/conditionLayout";
import { badgePose } from "../src/forge/conditionMotion";
import { conditionClicks } from "../src/forge/conditionClicks";
import assert from "node:assert/strict";
import test from "node:test";
import { applyCombatConditions, applyEffect, exhaustionPenalty, conditionKey, conditionIds, readConditions, removeCondition, resolveSaveEffect, syncHeroConditions, toggleCondition } from "../src/forge/conditions";
import { actionRule, attackHit, forge, health, outcome, saveEffectSource } from "../src/forge/trialRules";
import { concentrationCheck, concentrationDC } from "../src/forge/concentrationRules";
import { evaluateNotation, parseNotation } from "../src/forge/notation";

test("A single save applies a group and a repeat removes only its own effects", () => {
  const rule = actionRule("Пугало", "1d20{МДР-11:0:Испуг+Паралич}")!;
  const repeat = actionRule("Пугало", "1d20{МДР-11:0:Паралич+Испуг:Повтор}")!;
  const source = saveEffectSource("Пугало", rule);
  assert.equal(source, saveEffectSource("Пугало", repeat));
  const metadata = {};
  applyEffect(metadata, "Паралич", "other");
  resolveSaveEffect(metadata, rule.effect!, source, false, false);
  assert.deepEqual(readConditions(metadata), { frightened: [source], paralyzed: ["other", source] });
  resolveSaveEffect(metadata, repeat.effect!, source, true, true);
  assert.deepEqual(readConditions(metadata), { paralyzed: ["other"] });
  assert.throws(() => actionRule("GM", "1d20{МДР-11:0:Испуг+Ошибка}"));
});

test("Manual conditions toggle independently, retaining Forge data", () => {
  const metadata = { [forge + "Z005"]: 12 };
  const independent = conditionIds.filter(id => !id.startsWith("exhaustion"));
  for (const id of independent) toggleCondition(metadata, id);
  assert.deepEqual(Object.keys(readConditions(metadata)), independent);
  for (const id of independent) toggleCondition(metadata, id);
  assert.deepEqual(metadata, { [forge + "Z005"]: 12 });
});

test("A rug attack checks armor and critical faces without rolling damage", () => {
  const formula = "1d20{Обычная:0:Захват+Ослеплён}+5";
  const rule = actionRule("Ковёр удушения", formula)!;
  assert.equal(parseNotation(formula).physical.length, 1);
  assert.deepEqual(rule.damage, []);
  assert.equal(attackHit(rule, 1, 6, 5), false);
  assert.equal(attackHit(rule, 9, 14, 15), false);
  assert.equal(attackHit(rule, 10, 15, 15), true);
  assert.equal(attackHit(rule, 20, 25, 30), true);
  assert.equal(outcome(rule, 20, 25, 30), undefined);
  assert.throws(() => actionRule("GM", "1d20{Обычная:0}+5"));
});

test("Swallow attacks combine blindness and restraint only on a hit", () => {
  for (const prefix of ["1d20{Обычная", "2d20kh1{Преимущество", "2d20kl1{Помеха"]) {
    const formula = prefix + ":3d10+6:Ослеплён+Опутан}+10";
    const rule = actionRule("Лягемот", formula)!;
    assert.equal(parseNotation(formula).physical.length, prefix.startsWith("1") ? 1 : 2);
    assert.equal(outcome(rule, 4, 14, 15), undefined);
    assert.equal(outcome(rule, 5, 15, 15), "3d10+6");
    assert.equal(outcome(rule, 20, 30, 15), "3d10+6+30");
    const metadata = {};
    applyEffect(metadata, rule.effect!, "swallow");
    assert.deepEqual(readConditions(metadata), { blinded: ["swallow"], restrained: ["swallow"] });
  }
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
  assert.throws(() => actionRule("GM", "1d20{СИЛ-16:0:Захват+Сбит}"));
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
  assert.deepEqual(readConditions(metadata), { prone: ["tail", "zero-hp"], exhaustionI: ["recovery"] });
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

test("Two full clicks remove one badge even if it moves, while a drag or a different badge cancels the pair", () => {
  const removed: string[] = [];
  const clicks = conditionClicks(b => removed.push(b.id));
  const a = { token: "one", id: "prone", x: 5, y: 5, size: 20, originX: 0, originY: 0, angle: 0, radiusX: 10, radiusY: 10 } as const;
  const b = { ...a, id: "grappled" } as const;
  clicks.down(a);
  clicks.up(a, 0);
  clicks.down(b);
  clicks.up(b, 100);
  clicks.down(b);
  clicks.reset();
  clicks.up(b, 120);
  assert.deepEqual(removed, []);
  clicks.down(a);
  clicks.up(a, 200);
  clicks.down(a);
  clicks.up({ ...a, x: 9 }, 320);
  clicks.down(b);
  clicks.up(b, 420);
  clicks.down(b);
  clicks.up(b, 520);
  assert.deepEqual(removed, ["prone", "grappled"]);
  clicks.down(a);
  clicks.up(a, 600);
  clicks.down(a);
  clicks.up(a, 1100);
  assert.deepEqual(removed, ["prone", "grappled"]);
});

test("A moving badge stays clickable at its drawn position after consecutive removals and a drag", () => {
  const token = {
    id: "moving", layer: "CHARACTER", type: "IMAGE", visible: true,
    metadata: {}, scale: { x: 1, y: 1 }, rotation: 0,
    position: { x: 200, y: 300 }, grid: { dpi: 100, offset: { x: 50, y: 50 } },
    image: { width: 100, height: 100 },
  } as Image;
  for (const id of ["prone", "grappled", "restrained"] as const) toggleCondition(token.metadata, id);
  const initial = conditionLayout([token], 100);
  for (const badge of initial) displayedBadges.set(badgeKey(badge), badge);
  try {
    removeCondition(token.metadata, "prone");
    const remaining = conditionLayout([token], 100);
    for (const badge of remaining) {
      const start = displayedBadges.get(badgeKey(badge))!;
      const mid = badgePose({ badge: start, opacity: 1 }, badge, 90);
      displayedBadges.set(badgeKey(badge), mid.badge);
    }
    token.position.x += 50;
    const visible = visibleBadges(conditionLayout([token], 100));
    assert.equal(visible.length, 2);
    const position = displayedBadges.get("moving/grappled")!;
    const hit = badgeAt(visible, { x: position.x + 50, y: position.y });
    assert.equal(hit?.id, "grappled");
    removeCondition(token.metadata, hit!.id);
    assert.deepEqual(visibleBadges(conditionLayout([token], 100)).map(b => b.id), ["restrained"]);
  } finally {
    displayedBadges.clear();
  }
});

test("Map badges follow artwork, respect visibility and remove only the clicked condition", () => {
  const token = {
    id: "don", layer: "CHARACTER", type: "IMAGE", visible: true,
    metadata: {}, scale: { x: 1, y: 1 }, rotation: 0,
    position: { x: 200, y: 300 }, grid: { dpi: 100, offset: { x: 50, y: 50 } },
    image: { width: 100, height: 100 },
  } as Image;
  applyEffect(token.metadata, "Захват", "bite");
  const badges = conditionLayout([token], 150);
  assert.equal(badges.length, 2);
  assert.ok(badges[0].x < badges[1].x && badges.every(b => b.y < 300));
  assert.equal(badgeAt(badges, token.position), undefined);
  const clicked = badgeAt(badges, badges[1])!;
  assert.equal(clicked.id, "restrained");
  removeCondition(token.metadata, clicked.id);
  removeCondition(token.metadata, clicked.id);
  assert.deepEqual(readConditions(token.metadata), { grappled: ["bite"] });
  token.position.x += 40;
  const [moved] = conditionLayout([token], 150);
  assert.equal(moved.x, badges[0].x + 40);
  assert.equal(moved.size, 33);
  for (const cells of [2, 3, 5]) {
    token.scale.x = token.scale.y = cells;
    const [large] = conditionLayout([token], 150);
    assert.ok(Math.abs(large.size - moved.size * Math.sqrt(cells)) < 1e-8);
    assert.equal(large.radiusX, 75 * cells + large.size * .32);
    assert.equal(badgeAt([large], large)?.id, "grappled");
  }
  for (const id of conditionIds) {
    if (id !== "grappled") toggleCondition(token.metadata, id);
  }
  for (const cells of [1, 2, 3, 5]) {
    token.scale.x = token.scale.y = cells;
    const crowded = conditionLayout([token], 150);
    for (const [index, badge] of crowded.entries()) {
      if (!index) continue;
      const previous = crowded[index - 1];
      assert.ok(Math.hypot(previous.x - badge.x, previous.y - badge.y) >= badge.size);
    }
  }
  token.visible = false;
  assert.deepEqual(conditionLayout([token], 150), []);
});

test("Exhaustion has one active level and legacy death markers stay hidden", () => {
  const metadata = { [conditionKey]: { exhaustion: ["manual"], dead: ["manual"], prone: ["tail"] } };
  assert.deepEqual(readConditions(metadata), { exhaustionI: ["manual"], prone: ["tail"] });
  for (const id of ["exhaustionII", "exhaustionIII", "exhaustionIV", "exhaustionV", "exhaustionI"] as const) {
    toggleCondition(metadata, id);
    assert.deepEqual(readConditions(metadata), { [id]: ["manual"], prone: ["tail"] });
  }
  toggleCondition(metadata, "exhaustionI");
  assert.deepEqual(readConditions(metadata), { prone: ["tail"] });
  assert.equal(conditionIds.length, 22);
});

test("Dismissing an exhaustion badge lowers one level, preserving other conditions", () => {
  const metadata = { [conditionKey]: { exhaustionV: ["manual"], prone: ["tail"] } };
  const levels = ["exhaustionV", "exhaustionIV", "exhaustionIII", "exhaustionII", "exhaustionI"] as const;
  for (const id of levels) {
    assert.deepEqual(readConditions(metadata), { [id]: ["manual"], prone: ["tail"] });
    removeCondition(metadata, id);
    removeCondition(metadata, id);
  }
  assert.deepEqual(readConditions(metadata), { prone: ["tail"] });
});

test("Claws grab without restraining, and failed saves apply only the tagged state", () => {
  const metadata = {};
  const claw = actionRule("Скорпион", "1d20{Обычная:1d8+2:Схвачен}+4")!;
  assert.equal(outcome(claw, 12, 16, 16), "1d8+2");
  applyEffect(metadata, claw.effect!, "claw");
  assert.deepEqual(readConditions(metadata), { grappled: ["claw"] });
  for (const [notation, id] of [
    ["1d20{ЛОВ-12:0:Опутан}", "restrained"],
    ["1d20{ТЕЛ-14:0:Паралич}", "paralyzed"],
  ] as const) {
    const rule = actionRule("GM", notation)!;
    resolveSaveEffect(metadata, rule.effect!, "save", true, false);
    assert.equal(readConditions(metadata)[id], undefined);
    resolveSaveEffect(metadata, rule.effect!, "save", false, false);
    assert.deepEqual(readConditions(metadata)[id], ["save"]);
  }
});

test("Repeat saves remove only their own effect on success and never roll damage", () => {
  for (const [actor, dc, effect, damage, id] of [
    ["Мерренолот", 13, "Испуг", "0", "frightened"],
    ["Су-монстр", 11, "Оглушение", "5d6", "stunned"],
  ] as const) {
    const metadata = {};
    const initial = actionRule(actor, `1d20{МДР-${dc}:${damage}:${effect}}`)!;
    const repeat = actionRule(actor, `1d20{МДР-${dc}:0:${effect}:Повтор}`)!;
    assert.equal(repeat.repeat, true);
    assert.equal(outcome(initial, 5, 5, 0), damage === "0" ? undefined : damage);
    assert.equal(outcome(initial, 15, dc, 0), undefined);
    assert.equal(outcome(repeat, 5, 5, 0), undefined);
    const source = saveEffectSource(actor, initial);
    assert.equal(saveEffectSource(actor, repeat), source);
    toggleCondition(metadata, id);
    resolveSaveEffect(metadata, effect, source, false, false);
    resolveSaveEffect(metadata, effect, source, false, true);
    assert.deepEqual(readConditions(metadata)[id], ["manual", source]);
    resolveSaveEffect(metadata, effect, source, true, true);
    assert.deepEqual(readConditions(metadata)[id], ["manual"]);
    toggleCondition(metadata, id);
    resolveSaveEffect(metadata, effect, source, false, true);
    assert.deepEqual(readConditions(metadata), {});
  }
  assert.throws(() => actionRule("GM", "1d20{МДР-11:5d6:Оглушение:Повтор}"));
  assert.throws(() => actionRule("GM", "1d20{МДР-11:0:Повтор}"));
});

test("Recovery increases exhaustion once, at VI HP stay at zero, and an undo is not healing", () => {
  const metadata = { [forge + "name"]: "Гон", [forge + "Z005"]: 0, [forge + "Z042"]: 5 };
  syncHeroConditions(metadata, 0);
  assert.equal(exhaustionPenalty(metadata), 0);
  for (let level = 1; level <= 6; level++) {
    metadata[forge + "Z005"] = 4;
    syncHeroConditions(metadata, 0);
    assert.equal(exhaustionPenalty(metadata), Math.min(level, 5) * 2);
    assert.equal(metadata[forge + "Z005"], level === 6 ? 0 : 4);
    if (level === 6) break;
    syncHeroConditions(metadata, 4);
    assert.equal(exhaustionPenalty(metadata), level * 2);
    metadata[forge + "Z005"] = 0;
    syncHeroConditions(metadata, 4);
  }
  const restored = { [forge + "name"]: "Дон", [forge + "Z005"]: 0 };
  syncHeroConditions(restored, 7);
  restored[forge + "Z005"] = 7;
  syncHeroConditions(restored, 0, true);
  assert.deepEqual(readConditions(restored), {});
});

test("Concentration uses damage after mitigation and the target's exhausted Constitution save", () => {
  assert.deepEqual([1, 21, 23, 60, 100].map(concentrationDC), [10, 10, 11, 30, 30]);
  const m = { [forge + "Z005"]: 15, [forge + "Z042"]: 5, [forge + "Z025"]: "+5" };
  assert.equal(concentrationCheck(m, 10), undefined);
  toggleCondition(m, "concentration");
  toggleCondition(m, "exhaustionII");
  assert.equal(concentrationCheck(m, 0), undefined);
  const check = concentrationCheck(m, 23);
  assert.ok(check && check !== "lost");
  assert.equal(check.dc, 11);
  assert.equal(evaluateNotation(check.plan, "test", { "df-1-0": 10 }).totalValue, 11);
  toggleCondition(m, "stunned");
  assert.equal(concentrationCheck(m, 2), "lost");
  toggleCondition(m, "stunned");
  m[forge + "Z005"] = 0;
  assert.equal(concentrationCheck(m, 2), "lost");
});

test("Undo removes only the effects of that mass save and restores the old exhaustion level", () => {
  const metadata = {};
  toggleCondition(metadata, "prone");
  toggleCondition(metadata, "exhaustionI");
  const effects = ["prone", "restrained", "exhaustionIII"] as const;
  const previous = applyCombatConditions(metadata, [...effects], "mass", false);
  assert.deepEqual(readConditions(metadata), { prone: ["manual", "mass"], restrained: ["mass"], exhaustionIII: ["mass"] });
  applyCombatConditions(metadata, [...effects], "mass", true, previous);
  assert.deepEqual(readConditions(metadata), { prone: ["manual"], exhaustionI: ["manual"] });
});
