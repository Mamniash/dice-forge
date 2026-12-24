import OBR from "@owlbear-rodeo/sdk";
import { RollRequest } from "./bridge";
import { HistoryEntry, historyKey, readHistory, recordHistory } from "./history";
import { parseNotation, RollPlan, RollResult } from "./notation";
import { takeTarget } from "./targetTool";
import { actions, defense, forge, health, outcome, stat, trialAction } from "./trialRules";

type Perform = (plan: RollPlan, request: RollRequest) => Promise<RollResult>;

export async function runTrial(plan: RollPlan, request: RollRequest, perform: Perform, publish: (entry: HistoryEntry) => void) {
  const action = trialAction(request.diceNotation);
  if (!action || request.source !== "com.battle-system.forge") return perform(plan, request);
  const { actor, name: actionName } = actions[action];
  if (request.playerName !== actor) return perform(plan, request);
  const targetId = takeTarget();
  if (!targetId) {
    void OBR.notification.show("Сначала выбери цель клавишей E", "WARNING");
    throw Error("Сначала выбери цель клавишей E");
  }
  const [target] = await OBR.scene.items.getItems([targetId]);
  const m = target?.metadata;
  const hp = stat(m?.[forge + "Z005"]);
  const temp = stat(m?.[forge + "Z042"] ?? 0);
  const value = m && defense(action, m);
  if (!m || value === undefined || hp === undefined || temp === undefined || hp < 0 || temp < 0) {
    throw Error("Проверь характеристики цели в Forge!");
  }
  const name = String(m[forge + "name"]);
  const save = action === "spray";
  const result = await perform(save ? parseNotation("1d20" + (value < 0 ? "" : "+") + value) : plan, request);
  const dice = result.groups[0].dice;
  const natural = dice.find(d => d.kept)!.value;
  const formula = outcome(action, natural, result.totalValue, value);
  const label = actor + " · " + actionName;
  const check = save ? "ТЕЛ " + result.totalValue + " / Сл 17" : "Атака " + result.totalValue + " / КД " + value;
  const status = save ? (formula ? "Провал" : "Успех") : !formula ? "Промах" : natural === 20 ? "Крит" : "Попадание";
  const entry: HistoryEntry = {
    id: request.rollId, name: label, notation: check + " · " + status, summary: status,
    total: result.totalValue, target: "self", timestamp: Date.now(),
    combat: { kind: "saves", rows: [{ name, total: result.totalValue, success: !formula, dice: dice.map(d => d.value), modifier: result.totalValue - natural }] },
  };
  if (!formula) {
    publish(entry);
    return result;
  }
  try {
    const damage = await perform(parseNotation(formula), {
      ...request, rollId: crypto.randomUUID(), diceNotation: formula, rollTarget: "self", playerName: label,
    });
    publish({
      ...entry, timestamp: Date.now(), total: damage.totalValue,
      notation: entry.notation + " · " + formula + (action === "grasp" ? " · Без реакций до начала следующего хода цели" : ""),
      combat: { kind: "damage", rows: [{ name, damage: damage.totalValue }] },
      trial: { targetId, hp, temp },
    });
  } catch (error) {
    console.error(error);
    void OBR.notification.show("Бросок урона не завершён", "WARNING");
  }
  return result;
}

export async function applyTrial(id: string) {
  const key = historyKey(OBR.room.id, await OBR.player.getId());
  const entry = readHistory(key).find(e => e.id === id);
  const trial = entry?.trial;
  if (!entry || !trial || trial.applied || await OBR.player.getRole() !== "GM") return;
  if (Date.now() - entry.timestamp > 180000) throw Error("Время подтверждения истекло");
  const amount = entry.combat?.rows[0].damage;
  if (!Number.isSafeInteger(amount) || !amount || amount < 0) return;
  const [target] = await OBR.scene.items.getItems([trial.targetId]);
  if (!target) throw Error("Цель больше не на этой сцене");
  await OBR.scene.items.updateItems([target], ([item]) => {
    const m = item.metadata;
    if (stat(m[forge + "Z005"]) !== trial.hp || stat(m[forge + "Z042"] ?? 0) !== trial.temp) {
      throw Error("Хиты изменились. Проверь урон вручную");
    }
    const next = health(trial.hp, trial.temp, amount);
    m[forge + "Z005"] = next.hp;
    m[forge + "Z042"] = next.temp;
  });
  recordHistory(key, { ...entry, trial: { ...trial, applied: true } });
}
