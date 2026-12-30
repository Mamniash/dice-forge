import { applyEffect, resolveSaveEffect, syncHeroConditions } from "./conditions";
import manifest from "../../public/manifest.json";
import OBR from "@owlbear-rodeo/sdk";
import { RollRequest } from "./bridge";
import { ACTION_HISTORY, entryFromResult, HistoryEntry, historyKey, publicAction, readHistory, recordHistory } from "./history";
import { parseNotation, RollPlan, RollResult } from "./notation";
import { selectedTarget } from "./targetTool";
import { defense, forge, health, outcome, isCritical, actionRule, actionNotation, stat, saveEffectSource } from "./trialRules";

export type RollStage = "check" | { checkId: string };
type Perform = (plan: RollPlan, request: RollRequest, stage?: RollStage) => Promise<RollResult>;
const CHECK_PAUSE = 900;

export function shareAction(entry: HistoryEntry) {
  if (entry.target !== "everyone" || !entry.action) return;
  void OBR.broadcast.sendMessage(ACTION_HISTORY, publicAction(entry), { destination: "REMOTE" }).catch(console.warn);
}

export async function runTrial(plan: RollPlan, request: RollRequest, perform: Perform, publish: (entry: HistoryEntry) => void, gm: boolean) {
  if (request.source !== "com.battle-system.forge") return perform(plan, request);
  if (!gm) return perform(plan, request);
  let action;
  try {
    action = actionRule(request.playerName, request.diceNotation);
  } catch (error) {
    const received = request.diceNotation.slice(0, 100);
    const reason = error instanceof Error ? error.message : String(error);
    const message = `Dice Forge ${manifest.version} · ${received} · ${reason}`;
    void OBR.notification.show(message, "WARNING");
    throw new Error(message);
  }
  if (!action) return perform(plan, request);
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
  const save = Boolean(action.save);
  const saveDice = /^2d20k[hl]1/i.exec(actionNotation(request.diceNotation).trim())?.[0] ?? "1d20";
  const result = await perform(save ? parseNotation(saveDice + (value < 0 ? "" : "+") + value) : plan, request, "check");
  const dice = result.groups[0].dice;
  const natural = dice.find(d => d.kept)!.value;
  const formula = outcome(action, natural, result.totalValue, value);
  const label = request.playerName + " · " + action.name;
  const success = action.save && result.totalValue >= action.save.dc;
  const status = save ? (success ? "Успех" : "Провал") : !formula ? "Промах" : isCritical(action, natural) ? "Крит" : "Попадание";
  const entry: HistoryEntry = {
    ...entryFromResult(result, request.playerName, request.rollTarget),
    actionTarget: name,
    action: { status },
  };
  publish(entry);
  if (action.save && action.effect && (action.repeat ? success : !success)) {
    const effect = action.effect;
    const source = saveEffectSource(request.rollAs || request.playerName, action);
    const repeat = Boolean(action.repeat);
    await OBR.scene.items.updateItems([targetId], ([item]) => {
      if (item) resolveSaveEffect(item.metadata, effect, source, Boolean(success), repeat);
    });
  }
  if (!formula) return result;
  try {
    await new Promise(resolve => setTimeout(resolve, CHECK_PAUSE));
    const damage = await perform(parseNotation(formula), {
      ...request, source: "com.mamniash.dice-forge/action-damage", rollId: crypto.randomUUID(), diceNotation: formula, playerName: label,
    }, { checkId: result.rollId });
    const half = success && action.save?.half;
    const amount = Math.floor(damage.totalValue);
    publish({
      ...entryFromResult(damage, request.playerName, request.rollTarget),
      total: amount,
      actionTarget: name,
      action: { status: "Урон", checkId: result.rollId, reminder: half ? "Половина урона" : action.reminder },
      trial: amount > 0 ? { targetId, hp, temp, effect: save ? undefined : action.effect } : undefined,
    });
  } catch (error) {
    console.error(error);
    void OBR.notification.show("Ошибка броска урона", "WARNING");
  }
  return result;
}

export async function confirmTrial(id: string, apply: boolean) {
  const key = historyKey(OBR.room.id, await OBR.player.getId());
  const entry = readHistory(key).find(e => e.id === id);
  const trial = entry?.trial;
  if (!entry || !trial || trial.applied || await OBR.player.getRole() !== "GM") return;
  if (!apply) {
    if (entry.action) {
      const cancelled: HistoryEntry = { ...entry, trial: undefined, action: { ...entry.action, decision: "cancelled" } };
      recordHistory(key, cancelled);
      shareAction(cancelled);
    } else {
      localStorage.setItem(key, JSON.stringify(readHistory(key).filter(item => item.id !== id)));
    }
    return;
  }
  if (Date.now() - entry.timestamp > 180000) throw Error("Время подтверждения истекло");
  const amount = entry.action?.damage?.total ?? entry.total;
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
    if (trial.effect === "Захват" || trial.effect === "Схвачен") applyEffect(m, trial.effect, entry.id);
    syncHeroConditions(m, trial.hp);
  });
  const applied: HistoryEntry = entry.action
    ? { ...entry, trial: undefined, action: { ...entry.action, decision: "applied" } }
    : { ...entry, trial: { ...trial, applied: true } };
  recordHistory(key, applied);
  shareAction(applied);
}
