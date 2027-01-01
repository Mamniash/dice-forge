import { effects, type Effect } from "./effects";
import type { CombatEvent, CombatRow, CombatTarget, CombatDecision } from "./combatHistory";
import type { RollTarget } from "./bridge";
import { getPluginId } from "../plugin/getPluginId";
import type { RollResult } from "./notation";
import type { VisualMessage } from "./visual";

export const ACTION_HISTORY = getPluginId("action-history");
export const REPLAY_CHANNEL = getPluginId("replay");
export type ReplayData = Pick<VisualMessage, "style" | "dice" | "throws" | "transforms" | "criticals">;

export interface HistoryGroup {
  type: string;
  label?: string;
  negative?: boolean;
  values: [number, boolean][];
  total: number;
}

export interface HistoryEntry {
  id: string;
  name: string;
  notation: string;
  total: number;
  summary: string;
  target: RollTarget;
  timestamp: number;
  groups?: HistoryGroup[];
  modifiers?: number[];
  color?: string;
  replay?: ReplayData;
  trial?: {
    targetId: string;
    hp: number;
    temp: number;
    effect?: Effect;
    effectSource?: string;
    removeEffect?: boolean;
    applied?: boolean;
  };
  actionTarget?: string;
  action?: {
    status: string;
    kind?: "attack" | "save" | "damage" | "concentration";
    dc?: number;
    ability?: string;
    repeat?: boolean;
    effect?: Effect;
    removeEffect?: boolean;
    checkId?: string;
    // Older history entries stored both rolls in a single card.
    damage?: Pick<HistoryEntry, "groups" | "total" | "replay">;
    decision?: "applied" | "cancelled";
    reminder?: string;
  };
  combat?: { kind: CombatEvent["kind"]; rows: CombatRow[]; decision?: CombatDecision; actor?: string };
  combatTargets?: CombatTarget[];
}

export function entryFromResult(result: RollResult, name: string, target: RollTarget, timestamp = Date.now()): HistoryEntry {
  return { id: result.rollId, name, notation: result.diceNotation, total: result.totalValue, summary: result.rollSummary, target, timestamp,
    modifiers: result.modifiers,
    groups: result.groups.map(group => ({ type: group.diceType, label: group.description, negative: group.isNegative,
      values: group.dice.map(die => [die.value, die.kept]), total: group.total })) };
}

export function withReplay(entry: HistoryEntry, visual?: VisualMessage): HistoryEntry {
  if (!visual?.dice.length || !visual.transforms) return entry;
  const { style, dice, throws, transforms, criticals } = visual;
  return { ...entry, replay: { style, dice, throws, transforms, criticals } };
}

export const historyKey = (roomId: string, playerId: string) => getPluginId(`history/${roomId}/${playerId}`);

export function readHistory(key: string): HistoryEntry[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data) ? data.map((entry: HistoryEntry) => entry?.combat && entry.combat.kind !== "saves" && Array.isArray(entry.combat.rows) ? {
      ...entry, combat: { ...entry.combat, rows: entry.combat.rows.map(row => ({ name: row.name, damage: row.damage, effects: row.effects })) },
    } : entry) : [];
  } catch {
    return [];
  }
}

export function mergeHistory(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const previous = entries.find(item => item.id === entry.id);
  if (previous?.action && (!entry.action || previous.action.decision ||
      (previous.action.damage && !entry.action.damage))) return entries;
  // The detailed save event replaces its raw roll, even if messages arrive out of order.
  if (previous?.combat?.decision && entry.combat) {
    const prior = previous.combat.decision;
    if (prior === "cancelled" || prior === "undone" || (prior === "applied" && entry.combat.decision !== "undone") ||
        (prior === "pending" && entry.combat.decision === "pending" && previous.combatTargets)) return entries;
  }
  if (previous?.combat && !entry.combat) entry = { ...previous, replay: previous.replay ?? entry.replay };
  else if (entry.combat && previous) entry = { ...entry, replay: entry.replay ?? previous.replay };
  return [entry, ...entries.filter(item => item.id !== entry.id)]
    .sort((a, b) => b.timestamp - a.timestamp).slice(0, 100);
}

export function recordHistory(key: string, entry: HistoryEntry) {
  try {
    localStorage.setItem(key, JSON.stringify(mergeHistory(readHistory(key), entry)));
  } catch (error) {
    console.warn("Dice Forge history", error);
  }
}

export function publicAction(entry: HistoryEntry): HistoryEntry {
  const { id, name, notation, total, summary, timestamp, groups, modifiers, color, replay, actionTarget, action } = entry;
  const visible = action && { ...action };
  // Older cards can still be confirmed after an upgrade.
  if (visible && visible.kind !== "concentration") delete visible.dc;
  return { id, name, notation, total, summary, timestamp, groups, modifiers, color, replay, actionTarget, action: visible, target: "everyone" };
}

export function isPublicAction(value: unknown): value is HistoryEntry {
  if (!isHistoryEntry(value) || value.target !== "everyone" || value.trial ||
      typeof value.actionTarget !== "string" || typeof value.action?.status !== "string") return false;
  const { damage, decision, checkId, kind, ability, repeat, effect, removeEffect } = value.action;
  if (kind !== undefined && !["attack", "save", "damage", "concentration"].includes(kind)) return false;
  if (value.action.dc !== undefined && (kind !== "concentration" || !Number.isInteger(value.action.dc) ||
      value.action.dc < 10 || value.action.dc > 30)) return false;
  if (ability !== undefined && (typeof ability !== "string" || !["СИЛ", "ЛОВ", "ТЕЛ", "ИНТ", "МДР", "ХАР"].includes(ability))) return false;
  if (effect !== undefined && (typeof effect !== "string" || !Object.hasOwn(effects, effect))) return false;
  if (repeat !== undefined && typeof repeat !== "boolean") return false;
  if (removeEffect !== undefined && typeof removeEffect !== "boolean") return false;
  if (checkId !== undefined && (typeof checkId !== "string" || !checkId || checkId === value.id)) return false;
  if (decision && !["applied", "cancelled"].includes(decision)) return false;
  if (value.action.reminder !== undefined && typeof value.action.reminder !== "string") return false;
  return !damage || isHistoryEntry({ ...value, groups: damage.groups, total: damage.total });
}

export function isHistoryEntry(entry: unknown): entry is HistoryEntry {
  if (!entry || typeof entry !== "object") return false;
  const value = entry as HistoryEntry;
  return value.combat === undefined && typeof value.id === "string" && typeof value.name === "string" &&
    typeof value.notation === "string" && typeof value.summary === "string" &&
    Number.isFinite(value.total) && Number.isFinite(value.timestamp) &&
    (value.modifiers === undefined || (Array.isArray(value.modifiers) && value.modifiers.every(Number.isFinite))) &&
    ["everyone", "self", "dm", "gm_only"].includes(value.target) &&
    (value.groups === undefined || (Array.isArray(value.groups) && value.groups.every(group =>
      !!group && typeof group.type === "string" && Number.isFinite(group.total) && Array.isArray(group.values) &&
      group.values.every(die => Array.isArray(die) && Number.isFinite(die[0]) && typeof die[1] === "boolean"))));
}
