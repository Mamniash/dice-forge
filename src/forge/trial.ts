import { actorMetadata, withRollConditions } from "./forgeRoll";
import { concentrationChannel } from "./concentration";
import { readConditions } from "./conditions";
import { applyTrial } from "./trialConfirmation";
import manifest from "../../public/manifest.json";
import OBR from "@owlbear-rodeo/sdk";
import { RollRequest } from "./bridge";
import { ACTION_HISTORY, entryFromResult, HistoryEntry, historyKey, publicAction, readHistory, recordHistory } from "./history";
import { evaluateNotation, parseNotation, RollPlan, RollResult } from "./notation";
import { selectedTarget } from "./targetTool";
import { attackHit, defense, forge, outcome, isCritical, actionRule, actionNotation, stat, saveEffectSource } from "./trialRules";

export type RollStage = "check" | { checkId: string };
export type Perform = (plan: RollPlan, request: RollRequest, stage?: RollStage) => Promise<RollResult>;
const CHECK_PAUSE = 900;

export function shareAction(entry: HistoryEntry) {
  if (entry.target !== "everyone" || !entry.action) return;
  void OBR.broadcast.sendMessage(ACTION_HISTORY, publicAction(entry), { destination: "REMOTE" }).catch(console.warn);
}

export async function runTrial(plan: RollPlan, request: RollRequest, perform: Perform, publish: (entry: HistoryEntry) => void, gm: boolean) {
  if (request.source !== "com.battle-system.forge") return perform(plan, request);
  if (!plan.physical.some(die => die.type === "D20")) return perform(plan, request);
  const actor = request.rollAs || request.playerName;
  let action;
  try {
    action = actionRule(actor, request.diceNotation);
  } catch (error) {
    const received = request.diceNotation.slice(0, 100);
    const reason = error instanceof Error ? error.message : String(error);
    const message = `Dice Forge ${manifest.version} · ${received} · ${reason}`;
    void OBR.notification.show(message, "WARNING");
    throw new Error(message);
  }
  if (!action || !gm || !action.save) {
    const [items, selected] = await Promise.all([OBR.scene.items.getItems(), OBR.player.getSelection()]);
    const metadata = actorMetadata(items, actor, selected ?? [], request.diceNotation);
    plan = withRollConditions(plan, metadata, Boolean(action && !action.save));
  }
  if (!action || !gm) return perform(plan, request);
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
  const check = save ? withRollConditions(parseNotation(saveDice + (value < 0 ? "" : "+") + value), m) : plan;
  const result = await perform(check, request, "check");
  const dice = result.groups[0].dice;
  const natural = dice.find(d => d.kept)!.value;
  const formula = outcome(action, natural, result.totalValue, value);
  const label = actor + " · " + action.name;
  const success = action.save && result.totalValue >= action.save.dc;
  const hit = !save && attackHit(action, natural, result.totalValue, value);
  const status = save ? (success ? "Успех" : "Провал") : !hit ? "Промах" : isCritical(action, natural) ? "Крит" : "Попадание";
  const effect = (save ? (action.repeat ? success : !success) : hit) ? action.effect : undefined;
  const effectSource = save && effect ? saveEffectSource(actor, action) : undefined;
  const entry: HistoryEntry = {
    ...entryFromResult(result, actor, request.rollTarget),
    actionTarget: name,
    action: {
      status, kind: save ? "save" : "attack",
      ability: action.save?.ability, repeat: action.repeat,
      effect: formula ? undefined : effect, removeEffect: action.repeat,
    },
    trial: !formula && effect ? { targetId, hp, temp, effect, effectSource, removeEffect: action.repeat } : undefined,
  };
  publish(entry);
  if (!formula) return result;
  try {
    await new Promise(resolve => setTimeout(resolve, CHECK_PAUSE));
    const damagePlan = parseNotation(formula);
    const rollId = crypto.randomUUID();
    const damage = action.fixedDamage !== undefined ? evaluateNotation(damagePlan, rollId, {}) : await perform(damagePlan, {
      ...request, source: "com.mamniash.dice-forge/action-damage", rollId, diceNotation: formula, playerName: label,
    }, { checkId: result.rollId });
    const half = success && action.save?.half;
    const amount = Math.floor(damage.totalValue);
    const damageEffect = save ? effect : action.effect;
    publish({
      ...entryFromResult(damage, actor, request.rollTarget),
      total: amount,
      actionTarget: name,
      action: {
        status: "Урон", kind: "damage", checkId: result.rollId, effect: damageEffect,
        reminder: half ? "Половина урона" : action.reminder,
      },
      trial: amount > 0 || damageEffect ? { targetId, hp, temp, effect: damageEffect, effectSource } : undefined,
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
  let amount = 0;
  await OBR.scene.items.updateItems([trial.targetId], ([item]) => {
    if (!item) throw Error("Цель больше не на этой сцене");
    const appliedDamage = applyTrial(item.metadata, entry);
    if (readConditions(item.metadata).concentration) amount = appliedDamage;
  });
  const applied: HistoryEntry = entry.action
    ? { ...entry, trial: undefined, action: { ...entry.action, decision: "applied" } }
    : { ...entry, trial: { ...trial, applied: true } };
  recordHistory(key, applied);
  shareAction(applied);
  if (amount > 0) {
    await OBR.broadcast.sendMessage(concentrationChannel, {
      id: crypto.randomUUID(), targetId: trial.targetId, amount, target: entry.target,
    }, { destination: "LOCAL" }).catch(console.warn);
  }
}
