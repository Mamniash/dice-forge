import type { DiceRoll } from "../types/DiceRoll";
import type { DiceStyle } from "../types/DiceStyle";
import type { DiceThrow } from "../types/DiceThrow";
import type { DiceTransform } from "../types/DiceTransform";
import type { PhysicalDie, RollResult } from "./notation";
import type { HistoryEntry } from "./history";

export const STYLE_KEY = "com.mamniash.dice-forge/style";
const styles = ["GALAXY", "GEMSTONE", "GLASS", "IRON", "NEBULA", "SUNRISE", "SUNSET", "WALNUT"];
const types = ["D4", "D6", "D8", "D10", "D12", "D20", "D100"];

export function selectedStyle(): DiceStyle {
  try {
    const style = localStorage.getItem(STYLE_KEY);
    return (style && styles.includes(style) ? style : "GALAXY") as DiceStyle;
  } catch {
    return "GALAXY";
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function base64ToBytes(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

function pack(values: number[]): string {
  return bytesToBase64(new Uint8Array(Float32Array.from(values).buffer));
}

function unpack(encoded: string, count: number): Float32Array {
  const buffer = base64ToBytes(encoded);
  if (buffer.byteLength !== count * 4) throw new Error("Invalid visual dice data");
  const floats = new Float32Array(buffer.buffer);
  if (!floats.every(Number.isFinite)) throw new Error("Invalid visual dice value");
  return floats;
}

const vec = (v: ArrayLike<number>, index: number) => ({ x: v[index], y: v[index + 1], z: v[index + 2] });
const quat = (v: ArrayLike<number>, index: number) => ({ ...vec(v, index), w: v[index + 3] });
const vector = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];
const rotation = (v: { x: number; y: number; z: number; w: number }) => [...vector(v), v.w];

export type CriticalDie = { id: string; value: 1 | 20 };

export function criticalDice(result: RollResult, physical: PhysicalDie[], faces: Record<string, number>): CriticalDie[] {
  const ids = new Set(physical.filter(die => die.type === "D20").map(die => die.id));
  return result.groups.filter(group => group.diceType === "d20").flatMap(group => group.dice.flatMap(die => {
    const id = `${die.diceId}-0`;
    const value = die.value;
    return die.kept && (value === 1 || value === 20) && ids.has(id) && faces[id] === value ? [{ id, value }] : [];
  }));
}

export interface VisualMessage {
  id: string;
  name: string;
  style: DiceStyle;
  dice: PhysicalDie[];
  throws: string;
  transforms?: string;
  total?: number;
  summary?: string;
  private?: boolean;
  history?: HistoryEntry;
  criticals?: CriticalDie[];
  check?: true;
  previous?: VisualMessage;
}

export function attachCheck(wire: VisualMessage, checkId: string, previous?: VisualMessage): VisualMessage {
  if (!previous?.check || previous.id !== checkId || !previous.transforms || previous.private !== wire.private) {
    return wire;
  }
  return { ...wire, previous };
}

export function encodeThrows(dice: PhysicalDie[], throws: Record<string, DiceThrow>): string {
  return pack(dice.flatMap(({ id }) => {
    const t = throws[id];
    return [...vector(t.position), ...rotation(t.rotation), ...vector(t.linearVelocity), ...vector(t.angularVelocity)];
  }));
}

export function encodeTransforms(dice: PhysicalDie[], transforms: Record<string, DiceTransform>): string {
  return pack(dice.flatMap(({ id }) => [...vector(transforms[id].position), ...rotation(transforms[id].rotation)]));
}

export function decodeVisual(message: VisualMessage): { roll: DiceRoll; throws: Record<string, DiceThrow>; transforms?: Record<string, DiceTransform> } {
  if (!message || typeof message.id !== "string" || typeof message.name !== "string" ||
    !Array.isArray(message.dice) || message.dice.length > 100 || !styles.includes(message.style) ||
    message.dice.some(d => typeof d.id !== "string" || !types.includes(d.type)) ||
    new Set(message.dice.map(d => d.id)).size !== message.dice.length) throw new Error("Invalid visual dice message");
  if (message.previous) {
    const check = message.previous;
    if (!check.check || check.previous || !check.transforms || check.private !== message.private ||
        !Array.isArray(check.dice) || !check.dice.some(die => die.type === "D20") ||
        check.dice.filter(die => die.type === "D20").length > 2 ||
        check.dice.filter(die => die.type === "D4").length > 2 ||
        !check.dice.every(die => die.type === "D20" || die.type === "D4")) {
      throw new Error("Invalid previous roll");
    }
    decodeVisual(check);
  }
  const input = unpack(message.throws, message.dice.length * 13);
  const transforms = message.transforms !== undefined ? unpack(message.transforms, message.dice.length * 7) : undefined;
  const throws: Record<string, DiceThrow> = {};
  const fixed: Record<string, DiceTransform> = {};
  message.dice.forEach((die, i) => {
    const n = i * 13;
    throws[die.id] = { position: vec(input, n), rotation: quat(input, n + 3), linearVelocity: vec(input, n + 7), angularVelocity: vec(input, n + 10) };
    if (transforms) fixed[die.id] = { position: vec(transforms, i * 7), rotation: quat(transforms, i * 7 + 3) };
  });
  return { roll: { dice: message.dice.map(d => ({ ...d, style: message.style })) }, throws, transforms: transforms ? fixed : undefined };
}
