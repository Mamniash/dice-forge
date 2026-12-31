import { getPluginId } from "../plugin/getPluginId";
import type { HistoryEntry } from "./history";

export const COMBAT_HISTORY_CHANNEL = getPluginId("combat-history");

export interface CombatRow {
  name: string;
  total?: number;
  success?: boolean;
  damage?: number;
  dice?: number[];
  modifier?: number;
}

export type CombatDecision = "pending" | "applied" | "cancelled" | "undone";
export interface CombatTarget {
  id: string;
  hp: number;
  temp: number;
  previousTemp?: unknown;
}

export interface CombatEvent {
  id: string;
  kind: "saves" | "damage" | "undo";
  target: "everyone" | "self";
  timestamp: number;
  ability?: string;
  dc?: number;
  rows: CombatRow[];
  decision?: CombatDecision;
  actor?: string;
  proposal?: { id: string; amount: number }[];
}

const abilities: Record<string, string> = { str: "СИЛ", dex: "ЛОВ", con: "ТЕЛ", int: "ИНТ", wis: "МДР", cha: "ХАР" };
const integer = (value: unknown) => Number.isSafeInteger(value);

export function combatHistoryEntry(data: unknown): HistoryEntry | undefined {
  if (!data || typeof data !== "object") return;
  const event = data as CombatEvent;
  if (typeof event.id !== "string" || !event.id || event.id.length > 200 ||
      !["saves", "damage", "undo"].includes(event.kind) || !["everyone", "self"].includes(event.target) ||
      !integer(event.timestamp) || event.timestamp < 0 || !Array.isArray(event.rows) || !event.rows.length || event.rows.length > 500) return;
  const saves = event.kind === "saves";
  if (event.decision !== undefined && (event.kind !== "damage" ||
    !["pending", "applied", "cancelled", "undone"].includes(event.decision))) return;
  if (event.actor !== undefined && (typeof event.actor !== "string" || event.actor.length > 100)) return;
  if (saves && (!Object.hasOwn(abilities, event.ability ?? "") || (event.dc !== undefined && (!integer(event.dc) || event.dc < 1 || event.dc > 100)))) return;
  if (!event.rows.every(row => row && typeof row.name === "string" && row.name.length <= 500 &&
      (saves ? integer(row.total) && typeof row.success === "boolean" && (event.dc === undefined || row.success === (row.total! >= event.dc)) :
        integer(row.damage) && row.damage! >= 0))) return;
  const rows: CombatRow[] = event.rows.map(row => {
    if (saves) {
      const dice = row.dice;
      const modifier = row.modifier;
      const detailed = Array.isArray(dice) && dice.length >= 1 && dice.length <= 2 &&
        dice.every(value => integer(value) && value >= 1 && value <= 20) && modifier !== undefined && integer(modifier) && dice.includes(row.total! - modifier);
      return { name: row.name, total: row.total, success: row.success, ...(detailed ? { dice, modifier } : {}) };
    }
    return { name: row.name, damage: row.damage };
  });
  const total = saves ? rows.filter(row => row.success).length : rows.reduce((sum, row) => sum + row.damage!, 0);
  if (!integer(total)) return;
  const name = saves ? "Спасброски" : event.decision === "pending" ? "Подтвердить урон"
    : event.decision === "cancelled" ? "Урон отклонён"
    : event.kind === "undo" || event.decision === "undone" ? "Урон отменён" : "Применён урон";
  const notation = saves ? abilities[event.ability!] : "";
  return { id: event.id, name, notation, total, summary: notation, target: event.target, timestamp: event.timestamp,
    combat: { kind: event.kind, rows, decision: event.decision, actor: event.actor } };
}

export function proposedDamage(event: CombatEvent, saves: HistoryEntry, actor: string): CombatEvent | undefined {
  const proposal = event.proposal;
  if (event.kind !== "saves" || !Array.isArray(proposal) || proposal.length !== saves.combat?.rows.length ||
      proposal.some(row => !row || typeof row.id !== "string" || !row.id || row.id.length > 200 ||
        !integer(row.amount) || row.amount < 0) || new Set(proposal.map(row => row.id)).size !== proposal.length ||
      !proposal.some(row => row.amount > 0)) return;
  return {
    id: event.id + "/damage", target: event.target, timestamp: event.timestamp + 1,
    kind: "damage", actor: actor.slice(0, 100), decision: "pending",
    rows: proposal.map((row, i) => ({ name: saves.combat!.rows[i].name, damage: row.amount })),
  };
}
