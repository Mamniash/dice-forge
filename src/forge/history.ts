import type { CombatEvent, CombatRow } from "./combatHistory";
import type { RollTarget } from "./bridge";
import { getPluginId } from "../plugin/getPluginId";
import type { RollResult } from "./notation";
import type { VisualMessage } from "./visual";

export const REPLAY_CHANNEL = getPluginId("replay");
export type ReplayData = Pick<VisualMessage, "style" | "dice" | "throws" | "transforms" | "criticals">;

export interface HistoryGroup {
  type: string;
  label?: string;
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
  color?: string;
  replay?: ReplayData;
  trial?: { targetId: string; hp: number; temp: number; applied?: boolean };
  actionTarget?: string;
  combat?: { kind: CombatEvent["kind"]; rows: CombatRow[] };
}

export function entryFromResult(result: RollResult, name: string, target: RollTarget, timestamp = Date.now()): HistoryEntry {
  return { id: result.rollId, name, notation: result.diceNotation, total: result.totalValue, summary: result.rollSummary, target, timestamp,
    groups: result.groups.map(group => ({ type: group.diceType, label: group.description,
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
      ...entry, combat: { ...entry.combat, rows: entry.combat.rows.map(row => ({ name: row.name, damage: row.damage })) },
    } : entry) : [];
  } catch {
    return [];
  }
}

export function mergeHistory(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const previous = entries.find(item => item.id === entry.id);
  // The detailed save event replaces its raw roll, even if messages arrive out of order.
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

export function isHistoryEntry(entry: unknown): entry is HistoryEntry {
  if (!entry || typeof entry !== "object") return false;
  const value = entry as HistoryEntry;
  return value.combat === undefined && typeof value.id === "string" && typeof value.name === "string" &&
    typeof value.notation === "string" && typeof value.summary === "string" &&
    Number.isFinite(value.total) && Number.isFinite(value.timestamp) &&
    ["everyone", "self", "dm", "gm_only"].includes(value.target) &&
    (value.groups === undefined || (Array.isArray(value.groups) && value.groups.every(group =>
      !!group && typeof group.type === "string" && Number.isFinite(group.total) && Array.isArray(group.values) &&
      group.values.every(die => Array.isArray(die) && Number.isFinite(die[0]) && typeof die[1] === "boolean"))));
}
