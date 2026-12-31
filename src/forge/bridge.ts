import type { DamageEvent } from "./concentration";
import { getPluginId } from "../plugin/getPluginId";
import { NotationError, parseNotation, RollPlan, RollResult } from "./notation";

export const READY = "dice-plus/isReady";
export const VALIDATE = "dice-plus/validate-notation";
export const ROLL = "dice-plus/roll-request";

export type RollTarget = "everyone" | "self" | "dm" | "gm_only";
export type Destination = "ALL" | "LOCAL" | "REMOTE";

export interface PlayerIdentity {
  id: string;
  connectionId: string;
  name: string;
  role: "GM" | "PLAYER";
}

export interface RollRequest {
  rollId: string;
  playerId: string;
  playerName: string;
  rollTarget: RollTarget;
  diceNotation: string;
  showResults: boolean;
  timestamp: number;
  source: string;
  rollAs?: string;
}

export interface RollResponse {
  rollId: string;
  playerId: string;
  playerName: string;
  rollTarget: RollTarget;
  timestamp: number;
  rollAs?: string;
  result: RollResult;
}

export interface Transport {
  on(channel: string, receive: (event: { connectionId: string; data: unknown }) => void): () => void;
  send(channel: string, data: unknown, destination: Destination): Promise<void>;
  players(): Promise<PlayerIdentity[]>;
}

const targets: RollTarget[] = ["everyone", "self", "dm", "gm_only"];

function record(data: unknown): Record<string, unknown> | null {
  return data !== null && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

function requestFrom(data: unknown): RollRequest | null {
  const d = record(data);
  if (!d || typeof d.rollId !== "string" || !d.rollId || d.rollId.length > 200 ||
    typeof d.playerId !== "string" || typeof d.source !== "string" || !d.source.trim() || d.source.length > 160 ||
    typeof d.diceNotation !== "string") return null;
  const target = d.rollTarget ?? "everyone";
  if (!targets.includes(target as RollTarget)) return null;
  return {
    rollId: d.rollId, playerId: d.playerId, playerName: typeof d.playerName === "string" ? d.playerName : "",
    source: d.source, rollTarget: target as RollTarget, diceNotation: d.diceNotation,
    showResults: d.showResults !== false, timestamp: typeof d.timestamp === "number" ? d.timestamp : Date.now(),
    rollAs: typeof d.rollAs === "string" ? d.rollAs.trim().slice(0, 40) || undefined : undefined,
  };
}

/** Registers the public Dice+ contract on the persistent, local Owlbear iframe. */
export function registerBridge(options: {
  transport: Transport;
  identity: PlayerIdentity;
  perform(plan: RollPlan, request: RollRequest): Promise<RollResult>;
  deliverToGm?: (request: RollRequest, response: RollResponse, gms: PlayerIdentity[]) => Promise<void>;
  onDamage?: (event: DamageEvent) => Promise<void>;
  onError?: (error: unknown) => void;
}): () => void {
  const { transport, identity, perform, deliverToGm } = options;
  const queued = new Set<string>();
  const completed = new Set<string>();
  let chain = Promise.resolve();
  let disposed = false;
  const report = options.onError ?? console.error;
  const send = (channel: string, data: unknown, destination: Destination) => transport.send(channel, data, destination);
  const responseError = (request: RollRequest, error: unknown) => send(`${request.source}/roll-error`, {
    rollId: request.rollId,
    error: error instanceof Error ? error.message : String(error),
    notation: request.diceNotation,
  }, "LOCAL");

  const offReady = transport.on(READY, ({ data, connectionId }) => {
    const d = record(data);
    if (connectionId !== identity.connectionId || !d || "ready" in d || typeof d.requestId !== "string") return;
    void send(READY, { requestId: d.requestId, ready: true, timestamp: Date.now(), features: [] }, "LOCAL").catch(report);
  });
  const offValid = transport.on(VALIDATE, ({ data, connectionId }) => {
    const d = record(data);
    if (connectionId !== identity.connectionId || !d || "valid" in d || typeof d.requestId !== "string" || typeof d.notation !== "string") return;
    const base = { requestId: d.requestId, notation: d.notation, timestamp: Date.now() };
    try {
      parseNotation(d.notation);
      void send(VALIDATE, { ...base, valid: true }, "LOCAL").catch(report);
    } catch (error) {
      void send(VALIDATE, { ...base, valid: false, error: { message: error instanceof Error ? error.message : String(error), position: error instanceof NotationError ? error.position : 0 } }, "LOCAL").catch(report);
    }
  });

  async function handle(request: RollRequest, connectionId: string) {
    if (disposed || queued.has(request.rollId) || completed.has(request.rollId)) return;
    const own = connectionId === identity.connectionId && request.playerId === identity.id;
    if (!own && request.rollTarget !== "gm_only") return;
    let gms: PlayerIdentity[] = [];
    if (request.rollTarget === "dm" || request.rollTarget === "gm_only") {
      const players = await transport.players();
      const sender = own ? identity : players.find((p) => p.connectionId === connectionId && p.id === request.playerId);
      if (!sender) return;
      gms = [...players.filter((p) => p.role === "GM" && p.connectionId !== identity.connectionId), ...(identity.role === "GM" ? [identity] : [])].sort((a, b) => a.connectionId.localeCompare(b.connectionId));
      if (request.rollTarget === "gm_only") {
        const executor = sender.role === "GM" ? sender : gms[0];
        if (!executor) {
          if (own) await responseError(request, new Error("В комнате нет мастера для скрытого броска"));
          return;
        }
        if (executor.connectionId !== identity.connectionId) return;
      }
    }
    if (disposed || queued.has(request.rollId) || completed.has(request.rollId)) return;
    queued.add(request.rollId);
    const task = chain.then(async () => {
      if (disposed) return;
      try {
        const plan = parseNotation(request.diceNotation);
        const remoteGms = gms.filter((p) => p.connectionId !== identity.connectionId);
        if (request.rollTarget === "dm" && identity.role !== "GM" && !remoteGms.length) throw new Error("В комнате нет мастера для скрытого броска");
        if (request.rollTarget === "dm" && remoteGms.length && !deliverToGm) throw new Error("Приватный канал мастера недоступен");
        const result = await perform(plan, request);
        const response: RollResponse = {
          rollId: request.rollId, playerId: request.playerId, playerName: request.playerName,
          rollAs: request.rollAs, rollTarget: request.rollTarget, timestamp: request.timestamp, result,
        };
        if (request.rollTarget === "dm" && remoteGms.length) await deliverToGm!(request, response, remoteGms);
        await send(`${request.source}/roll-result`, response, request.rollTarget === "everyone" ? "ALL" : "LOCAL");
      } catch (error) {
        await responseError(request, error);
      } finally {
        queued.delete(request.rollId);
        completed.add(request.rollId);
        if (completed.size > 500) completed.delete(completed.values().next().value as string);
      }
    });
    chain = task.catch(report);
    await task;
  }

  const offRoll = transport.on(ROLL, ({ data, connectionId }) => {
    const request = requestFrom(data);
    if (request) void handle(request, connectionId).catch(report);
  });

  const offDamage = transport.on(getPluginId("concentration"), ({ data, connectionId }) => {
    if (identity.role !== "GM" || connectionId !== identity.connectionId || !options.onDamage) return;
    const event = data as DamageEvent;
    if (!event || typeof event.id !== "string" || !event.id || typeof event.targetId !== "string" ||
        !event.targetId || !Number.isSafeInteger(event.amount) || event.amount <= 0 || !targets.includes(event.target) ||
        queued.has(event.id) || completed.has(event.id)) return;
    queued.add(event.id);
    chain = chain.then(async () => {
      if (!disposed) await options.onDamage!(event);
    }).catch(report).finally(() => {
      queued.delete(event.id);
      completed.add(event.id);
      if (completed.size > 500) completed.delete(completed.values().next().value as string);
    });
  });
  return () => { disposed = true; offReady(); offValid(); offRoll(); offDamage(); };
}
