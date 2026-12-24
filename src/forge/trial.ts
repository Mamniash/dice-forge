import OBR from "@owlbear-rodeo/sdk";
import { RollRequest } from "./bridge";
import { HistoryEntry, historyKey, readHistory, recordHistory } from "./history";
import { parseNotation, RollPlan, RollResult } from "./notation";
import { selectedTarget } from "./targetTool";
import { defense, forge, health, outcome, resolveAction, stat } from "./trialRules";

type Perform = (plan: RollPlan, request: RollRequest) => Promise<RollResult>;

export async function runTrial(plan: RollPlan, request: RollRequest, perform: Perform, publish: (entry: HistoryEntry) => void, gm: boolean) {
  if (request.source !== "com.battle-system.forge") return perform(plan, request);
  const resolved = resolveAction(request.playerName, request.diceNotation);
  if (!resolved) return perform(plan, request);
  const { key: action, name: actionName, damage: damageDice } = resolved;
  if (resolved.check !== request.diceNotation) plan = parseNotation(resolved.check);
  if (!gm) return perform(plan, request);
  const targetId = await selectedTarget();
  if (!targetId) throw Error("Сначала выбери цель клавишей E");
  const [target] = await OBR.scene.items.getItems([targetId]);
  const m = target?.metadata;
  const hp = stat(m?.[forge + "Z005"]);
  const temp = stat(m?.[forge + "Z042"] ?? 0);
  const value = m && defense(action, m);
  if (!m || !m[forge + "name"] || value === undefined || hp === undefined || temp === undefined || hp < 0 || temp < 0) {
    throw Error("Проверь характеристики цели в Forge!");
  }
  const name = String(m[forge + "name"]);
  const save = action === "spray";
  const result = await perform(save ? parseNotation("1d20" + (value < 0 ? "" : "+") + value) : plan, request);
  const dice = result.groups[0].dice;
  const natural = dice.find(d => d.kept)!.value;
  const formula = outcome(action, natural, result.totalValue, value, damageDice);
  const label = request.playerName + " · " + actionName;
  const status = save ? (formula ? "Провал" : "Успех") : !formula ? "Промах" : natural === 20 ? "Крит" : "Попадание";
  const entry: HistoryEntry = {
    id: request.rollId, name: label, notation: status, summary: status,
    total: result.totalValue, target: "self", timestamp: Date.now(),
    actionTarget: name,
  };
  if (!formula) {
    publish(entry);
    return result;
  }
  try {
    const damage = await perform(parseNotation(formula), {
      ...request, source: "com.mamniash.dice-forge/action-damage", rollId: crypto.randomUUID(), diceNotation: formula, rollTarget: "self", playerName: label,
    });
    publish({
      ...entry, timestamp: Date.now(), total: damage.totalValue,
      notation: action === "grasp" ? "Без реакций до начала следующего хода цели" : "",
      trial: { targetId, hp, temp },
    });
  } catch (error) {
    console.error(error);
    publish({ ...entry, summary: "Ошибка броска урона" });
  }
  return result;
}

export async function confirmTrial(id: string, apply: boolean) {
  const key = historyKey(OBR.room.id, await OBR.player.getId());
  const entry = readHistory(key).find(e => e.id === id);
  const trial = entry?.trial;
  if (!entry || !trial || trial.applied || await OBR.player.getRole() !== "GM") return;
  if (!apply) {
    localStorage.setItem(key, JSON.stringify(readHistory(key).filter(item => item.id !== id)));
    return;
  }
  if (Date.now() - entry.timestamp > 180000) throw Error("Время подтверждения истекло");
  const amount = entry.total;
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
