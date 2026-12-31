import OBR, { type Item } from "@owlbear-rodeo/sdk";
import { COMBAT_HISTORY_CHANNEL, combatHistoryEntry, proposedDamage, type CombatEvent } from "./combatHistory";
import { historyKey, readHistory, recordHistory, type HistoryEntry } from "./history";
import { forge, health, stat } from "./trialRules";
import { applyCombatConditions, undoKey } from "./conditions";
import { concentrationChannel } from "./concentration";

export async function prepareDamage(event: CombatEvent, saves: HistoryEntry, actor: string) {
  const pending = proposedDamage(event, saves, actor);
  if (!pending) return;
  const entry = combatHistoryEntry(pending);
  if (!entry) return;
  const ids = event.proposal!.map(row => row.id);
  const items = await OBR.scene.items.getItems(ids);
  entry.combatTargets = ids.map((id, index) => {
    const item = items.find(token => token.id === id);
    const m = item?.metadata;
    const hp = stat(m?.[forge + "Z005"]);
    const temp = stat(m?.[forge + "Z042"] ?? 0);
    if (!m || m[forge + "name"] !== pending.rows[index].name || hp === undefined || hp < 0 ||
        temp === undefined || temp < 0) throw Error("Проверь цели в Forge");
    return { id, hp, temp, previousTemp: m[forge + "Z042"] };
  });
  return entry;
}

export function changeHealth(items: Item[], entry: HistoryEntry, amounts: number[], undo: boolean) {
  const targets = entry.combatTargets!;
  if (items.length !== targets.length || amounts.length !== targets.length) throw Error("Состав целей изменился");
  const changes = targets.map((target, i) => {
    const item = items.find(token => token.id === target.id);
    const m = item?.metadata;
    if (!m || m[forge + "name"] !== entry.combat!.rows[i].name) throw Error("Цель больше не на этой сцене");
    const amount = amounts[i];
    if (!Number.isSafeInteger(amount) || amount < 0) throw Error("Проверь урон");
    const next = health(target.hp, target.temp, amount);
    const expected = undo ? next : target;
    if (stat(m[forge + "Z005"]) !== expected.hp || stat(m[forge + "Z042"] ?? 0) !== expected.temp) {
      throw Error("Хиты изменились. Проверь урон вручную");
    }
    return { m, target, next, amount, effects: entry.combat!.rows[i].effects };
  });
  for (const { m, target, next, amount, effects } of changes) {
    if (effects?.length) {
      const previous = applyCombatConditions(m, effects, entry.id, undo, target.previousExhaustion);
      if (!undo && previous) target.previousExhaustion = previous;
    }
    if (!amount) continue;
    if (undo) {
      if (next.hp === 0 && target.hp > 0) m[undoKey] = crypto.randomUUID();
      m[forge + "Z005"] = target.hp;
      if (target.previousTemp === undefined) delete m[forge + "Z042"];
      else m[forge + "Z042"] = target.previousTemp;
    } else {
      m[forge + "Z005"] = next.hp;
      m[forge + "Z042"] = next.temp;
    }
  }
}

const busy = new Set<string>();
export async function confirmCombat(id: string, operation: "apply" | "cancel" | "undo", amounts: number[]) {
  if (busy.has(id)) return;
  busy.add(id);
  try {
    if (await OBR.player.getRole() !== "GM") return;
    const key = historyKey(OBR.room.id, await OBR.player.getId());
    const entry = readHistory(key).find(row => row.id === id);
    const targets = entry?.combatTargets;
    const combat = entry?.combat;
    if (!entry || !targets || !combat || combat.decision !== (operation === "undo" ? "applied" : "pending")) return;
    if (operation !== "apply") amounts = combat.rows.map(row => row.damage!);
    if (operation !== "cancel") {
      await OBR.scene.items.updateItems(targets.map(t => t.id), items => changeHealth(items, entry, amounts, operation === "undo"));
    }
    const event: CombatEvent = {
      id, kind: "damage", target: entry.target === "everyone" ? "everyone" : "self", timestamp: entry.timestamp,
      actor: combat.actor, decision: operation === "apply" ? "applied" : operation === "undo" ? "undone" : "cancelled",
      rows: combat.rows.map((row, i) => ({ name: row.name, damage: amounts[i], effects: row.effects })),
    };
    const result = combatHistoryEntry(event)!;
    if (operation === "apply") result.combatTargets = targets;
    recordHistory(key, result);
    if (event.target === "everyone") {
      void OBR.broadcast.sendMessage(COMBAT_HISTORY_CHANNEL, event, { destination: "REMOTE" }).catch(console.warn);
    }
    if (operation === "apply") {
      for (const [index, target] of targets.entries()) {
        if (amounts[index] > 0) {
          await OBR.broadcast.sendMessage(concentrationChannel, {
            id: id + "/" + target.id, targetId: target.id, amount: amounts[index], target: entry.target,
          }, { destination: "LOCAL" }).catch(console.warn);
        }
      }
    }
  } finally { busy.delete(id); }
}
