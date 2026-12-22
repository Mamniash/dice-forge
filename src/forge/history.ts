import type { RollTarget } from "./bridge";
import { getPluginId } from "../plugin/getPluginId";

export interface HistoryEntry {
  id: string;
  name: string;
  notation: string;
  total: number;
  summary: string;
  target: RollTarget;
  timestamp: number;
}

export const historyKey = (roomId: string, playerId: string) => getPluginId(`history/${roomId}/${playerId}`);

export function readHistory(key: string): HistoryEntry[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function mergeHistory(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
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
  return typeof value.id === "string" && typeof value.name === "string" &&
    typeof value.notation === "string" && typeof value.summary === "string" &&
    Number.isFinite(value.total) && Number.isFinite(value.timestamp) &&
    ["everyone", "self", "dm", "gm_only"].includes(value.target);
}
