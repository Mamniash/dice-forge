import OBR, { Player } from "@owlbear-rodeo/sdk";
import { Canvas, useThree } from "@react-three/fiber";
import { Environment, OrthographicCamera } from "@react-three/drei";
import { Box } from "@mui/material";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DiceRoll } from "../dice/DiceRoll";
import { ARENA_ZOOM } from "../colliders/TrayColliders";
import { AudioListenerProvider } from "../audio/AudioListenerProvider";
import { DiceThrower, randomLinearVelocity } from "../helpers/DiceThrower";
import { getPluginId } from "../plugin/getPluginId";
import { DiceTransform } from "../types/DiceTransform";
import environment from "../environment.hdr";
import { registerBridge, RollRequest, Transport } from "./bridge";
import { evaluateNotation, RollPlan, RollResult } from "./notation";
import { createPrivateRelay } from "./privateRelay";
import { attachCheck, criticalDice, decodeVisual, encodeThrows, encodeTransforms, selectedStyle, VisualMessage } from "./visual";
import { ACTION_HISTORY, isPublicAction, HistoryEntry, entryFromResult, historyKey, isHistoryEntry, recordHistory, readHistory, REPLAY_CHANNEL, withReplay } from "./history";

import { prepareDamage } from "./combatConfirmation";
import { COMBAT_HISTORY_CHANNEL, combatHistoryEntry, type CombatEvent } from "./combatHistory";
import { runConcentration } from "./concentration";
import { runTrial, shareAction, type RollStage } from "./trial";
import { ArenaShadows } from "./ArenaShadows";
import "./criticalEffects.css";

const VISUAL = getPluginId("external-visual");
const SHOW_TIME = 2600;
const ROLL_TIMEOUT = 25000;

interface PendingRoll {
  wire: VisualMessage;
  request: RollRequest;
  plan: RollPlan;
  faces: Record<string, number>;
  transforms: Record<string, DiceTransform>;
  resolve: (value: RollResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function ArenaCamera() {
  const { size } = useThree();
  const zoom = ARENA_ZOOM * Math.min(size.width / 4.65, size.height / 2.65);
  return <OrthographicCamera manual makeDefault position={[0, 5, 0]} rotation={[-Math.PI / 2, 0, 0]}
    left={-size.width / 2} right={size.width / 2} top={size.height / 2} bottom={-size.height / 2} zoom={zoom} near={0.1} far={20} />;
}

function DiceOverlay({ wire, onFinish }: { wire: VisualMessage; onFinish?: (id: string, value: number, transform: DiceTransform) => void }) {
  const data = useMemo(() => decodeVisual(wire), [wire]);
  const settledChecks = useMemo(() => wire.previous && decodeVisual(wire.previous).transforms, [wire.previous]);
  return <Box component="div" data-testid="dice-overlay" sx={{
    position: "absolute", inset: 0, pointerEvents: "none", background: "transparent",
    containerType: "size", "--arena-zoom": ARENA_ZOOM,
  }}>
    <Canvas frameloop="demand" gl={{ alpha: true, antialias: true }} dpr={[1, 1.5]}>
      <Suspense fallback={null}>
        <ArenaCamera />
        <AudioListenerProvider autoStart volume={0.45}>
          <Environment files={environment} />
          <ambientLight intensity={0.3} />
          <directionalLight position={[-3, 5, 2]} intensity={0.7} />
          <DiceRoll key={wire.id} arena settledChecks={settledChecks} roll={data.roll} rollThrows={data.throws} finishedTransforms={data.transforms} onRollFinished={onFinish} />
          <ArenaShadows dice={wire.dice} settled={Boolean(data.transforms)} />
        </AudioListenerProvider>
      </Suspense>
    </Canvas>
    {data.transforms && Array.isArray(wire.criticals) && wire.criticals.map(critical => {
      const transform = data.transforms?.[critical.id];
      if (!transform || (critical.value !== 1 && critical.value !== 20)) return null;
      const { x, z } = transform.position;
      return <Box component="div" key={critical.id} className={`df-critical df-critical-${critical.value}`}
        sx={{ "--die-x": x, "--die-z": z }}>
        <span className="df-critical-ring" /><span className="df-critical-halo" />
        <span className="df-critical-number">{critical.value}</span>
      </Box>;
    })}
  </Box>;
}

// Runs in an always-available, click-through Owlbear modal. The room remains interactive.
export function ExternalRolls() {
  const [local, setLocal] = useState<VisualMessage | null>(null);
  const [remote, setRemote] = useState<VisualMessage | null>(null);
  const pending = useRef<PendingRoll | null>(null);
  const lastVisual = useRef<VisualMessage | undefined>();
  const saveVisuals = useRef(new Map<string, VisualMessage>());
  const rememberSave = useCallback((visual: VisualMessage) => {
    const cache = saveVisuals.current;
    cache.set(visual.id, visual);
    if (cache.size > 20) cache.delete(cache.keys().next().value!);
  }, []);
  const historyStorage = useRef("");
  const playerColor = useRef<string>();
  const remoteReplayTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const active = local || remote;
  const isLocal = active === local;

  const publishEntry = useCallback((entry: HistoryEntry) => {
    if (historyStorage.current) recordHistory(historyStorage.current, entry);
  }, []);

  const publishAction = useCallback((entry: HistoryEntry) => {
    const visual = lastVisual.current;
    const record = withReplay({ ...entry, color: playerColor.current }, visual?.id === entry.id ? visual : undefined);
    publishEntry(record);
    shareAction(record);
  }, [publishEntry]);

  useEffect(() => {
    if (!local || local.total === undefined) return;
    const timer = setTimeout(() => setLocal(v => v?.id === local.id ? null : v), SHOW_TIME);
    return () => clearTimeout(timer);
  }, [local]);
  useEffect(() => {
    if (!remote) return;
    const timer = setTimeout(() => setRemote(v => v?.id === remote.id ? null : v), remote.total === undefined ? ROLL_TIMEOUT : SHOW_TIME);
    return () => clearTimeout(timer);
  }, [remote]);

  const fail = useCallback((error: Error) => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    clearTimeout(current.timer);
    setLocal(v => v?.id === current.wire.id ? null : v);
    current.reject(error);
  }, []);

  const finish = useCallback(async () => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    clearTimeout(current.timer);
    try {
      const result = evaluateNotation(current.plan, current.request.rollId, current.faces);
      const entry = { ...entryFromResult(result, current.wire.name, current.request.rollTarget), color: playerColor.current };
      const isSaveTable = current.request.source === "local.forge-combat" && result.groups.some(group => /^FC\d+$/.test(group.description ?? ""));
      const separate = !current.wire.check && !isSaveTable && current.request.source !== getPluginId("action-damage");
      const visual: VisualMessage = { ...current.wire, transforms: encodeTransforms(current.plan.physical, current.transforms),
        total: result.totalValue, summary: result.rollSummary.slice(0, 1000), history: separate ? entry : undefined,
        criticals: criticalDice(result, current.plan.physical, current.faces) };
      lastVisual.current = visual;
      setLocal(visual);
      if (isSaveTable) rememberSave(visual);
      if (separate) publishEntry(withReplay(entry, visual));
      if (current.request.rollTarget === "everyone") {
        // A failed visual update must not discard a valid mechanical result.
        await OBR.broadcast.sendMessage(VISUAL, visual, { destination: "ALL" }).catch(error => console.warn("Dice Forge visual", error));
      }
      current.resolve(result);
    } catch (error) {
      setLocal(null);
      current.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }, [publishEntry, rememberSave]);

  const handleFace = useCallback((id: string, value: number, transform: DiceTransform) => {
    const current = pending.current;
    if (!current || Object.prototype.hasOwnProperty.call(current.faces, id) || !current.plan.physical.some(d => d.id === id)) return;
    current.faces[id] = value;
    current.transforms[id] = transform;
    if (Object.keys(current.faces).length === current.plan.physical.length) void finish();
  }, [finish]);

  const perform = useCallback((plan: RollPlan, request: RollRequest, stage?: RollStage): Promise<RollResult> => {
    if (pending.current) return Promise.reject(new Error("Предыдущий бросок ещё не завершён"));
    const thrower = new DiceThrower();
    const throws = Object.fromEntries(plan.physical.map((d, i) => {
      const initial = thrower.getDiceThrow(i);
      const position = { x: initial.position.x * 2.2 - 1.1, y: initial.position.y, z: initial.position.z * 1.15 };
      return [d.id, { ...initial, position, linearVelocity: randomLinearVelocity(position, 2.4) }];
    }));
    let wire: VisualMessage = { id: request.rollId, name: request.rollAs || request.playerName || "Dice Forge", style: selectedStyle(), dice: plan.physical,
      throws: encodeThrows(plan.physical, throws), private: request.rollTarget !== "everyone" };
    if (stage === "check") wire.check = true;
    else if (stage) wire = attachCheck(wire, stage.checkId, lastVisual.current);
    return new Promise((resolve, reject) => {
      pending.current = { wire, request, plan, faces: {}, transforms: {}, resolve, reject, timer: setTimeout(() => fail(new Error("3D-бросок не завершился вовремя")), ROLL_TIMEOUT) };
      setLocal(wire);
      const announce = request.rollTarget === "everyone" ? OBR.broadcast.sendMessage(VISUAL, wire, { destination: "ALL" }) : Promise.resolve();
      void announce.catch(error => console.warn("Dice Forge visual", error));
      if (!plan.physical.length) void finish();
    });
  }, [fail, finish]);

  useEffect(() => {
    let disposed = false;
    let unregister: (() => void) | undefined;
    let offVisual: (() => void) | undefined;
    let offCombat: (() => void) | undefined;
    let offAction: (() => void) | undefined;
    let offReplay: (() => void) | undefined;
    let closePrivate: (() => void) | undefined;
    void (async () => {
      const [id, connectionId, name, role] = await Promise.all([OBR.player.getId(), OBR.player.getConnectionId(), OBR.player.getName(), OBR.player.getRole()]);
      if (disposed) return;
      const identity = { id, connectionId, name, role };
      void OBR.player.getColor().then(color => { playerColor.current = color; }).catch(() => {});
      historyStorage.current = historyKey(OBR.room.id, id);
      const transport: Transport = {
        on: (channel, handler) => OBR.broadcast.onMessage(channel, handler),
        send: (channel, data, destination) => OBR.broadcast.sendMessage(channel, data, { destination }),
        players: async () => (await OBR.party.getPlayers()).map((p: Player) => ({ id: p.id, connectionId: p.connectionId, name: p.name, role: p.role })),
      };
      const privateRelay = createPrivateRelay(identity, payload => {
        const response = payload.response;
        const check = payload.visual?.previous ?? payload.visual;
        const entry = { ...entryFromResult(response.result, response.rollAs || response.playerName, response.rollTarget), color: check?.history?.color };
        const shared = check?.history;
        if (shared?.action && !shared.trial && shared.id === response.rollId && shared.target === "dm" && isHistoryEntry(shared)) {
          publishEntry(shared);
          const damage = payload.visual?.history;
          if (damage?.action?.checkId === shared.id && !damage.trial && damage.target === "dm" && isHistoryEntry(damage)) {
            publishEntry(damage);
          }
        } else publishEntry(withReplay(entry, check));
        if (!payload.visual) return;
        try {
          const message = payload.visual;
          decodeVisual(message);
          if (!message.dice.length) return;
          setRemote({ ...message, total: undefined, transforms: undefined });
          clearTimeout(remoteReplayTimers.current.get(message.id));
          remoteReplayTimers.current.set(message.id, setTimeout(() => {
            setRemote(previous => previous?.id === message.id ? message : previous);
            remoteReplayTimers.current.delete(message.id);
          }, 1600));
        } catch (error) { console.error(error); }
      }).then(relay => { if (disposed) relay.close(); else closePrivate = relay.close; return relay; });
      void privateRelay.catch(error => console.warn("Dice Forge private channel", error));
      offVisual = OBR.broadcast.onMessage(VISUAL, ({ data, connectionId: sender }) => {
        if (sender === connectionId || !data || typeof data !== "object") return;
        const message = data as VisualMessage;
        if (message.private) return;
        try {
          decodeVisual(message);
          if (isHistoryEntry(message.history) && !message.history.trial && !message.history.action && message.history.id === message.id && message.history.target === "everyone") publishEntry(withReplay(message.history, message));
          if (message.transforms && !message.history && !message.check && !message.previous) {
            rememberSave(message);
          }
          if (message.dice.length) setRemote(message);
        } catch (error) { console.warn("Dice Forge visual", error); }
      });
      offAction = OBR.broadcast.onMessage(ACTION_HISTORY, ({ data, connectionId: sender }) => {
        if (sender === connectionId || !isPublicAction(data)) return;
        void transport.players().then(players => {
          if (!disposed && players.some(player => player.connectionId === sender && player.role === "GM")) publishEntry(data);
        }).catch(console.warn);
      });
      offCombat = OBR.broadcast.onMessage(COMBAT_HISTORY_CHANNEL, ({ data, connectionId: sender }) => {
        const combat = combatHistoryEntry(data);
        if (!combat || (sender !== connectionId && combat.target !== "everyone")) return;
        const event = data as CombatEvent;
        void (async () => {
          const author = sender === connectionId ? identity : (await transport.players()).find(p => p.connectionId === sender);
          if (!author || disposed || (author.role !== "GM" && (event.kind !== "saves" || !event.proposal || event.target !== "everyone"))) return;
          const entry = withReplay(combat, saveVisuals.current.get(combat.id));
          saveVisuals.current.delete(combat.id);
          publishEntry(entry);
          if (role !== "GM" || !event.proposal) return;
          const pending = await prepareDamage(event, entry, author.name);
          if (!pending || disposed) return;
          publishEntry(pending);
          if (pending.target === "everyone") {
            const publicEvent = { id: pending.id, timestamp: pending.timestamp, target: pending.target, ...pending.combat };
            await transport.send(COMBAT_HISTORY_CHANNEL, publicEvent, "REMOTE");
          }
        })().catch(error => {
          console.warn(error);
          if (role === "GM") void OBR.notification.show("Не удалось подготовить урон. Проверь цели в Forge", "WARNING");
        });
      });
      offReplay = OBR.broadcast.onMessage(REPLAY_CHANNEL, ({ data, connectionId: sender }) => {
        if (sender !== connectionId || pending.current || !data || typeof data !== "object") return;
        const id = (data as { id?: string }).id;
        const entry = readHistory(historyStorage.current).find(item => item.id === id);
        if (!entry?.replay) return;
        const damage = entry.action?.damage;
        const visual: VisualMessage = { ...entry.replay, id: `replay-${crypto.randomUUID()}`, name: entry.name, total: entry.total, private: true };
        const followup: VisualMessage | undefined = damage?.replay ? {
          ...damage.replay, id: `replay-${crypto.randomUUID()}`, name: entry.name, total: damage.total, private: true,
          previous: { ...visual, check: true },
        } : undefined;
        try { decodeVisual(followup ?? visual); } catch { return; }
        setLocal(null);
        setRemote({ ...visual, total: undefined, transforms: undefined });
        remoteReplayTimers.current.set(visual.id, setTimeout(() => {
          remoteReplayTimers.current.delete(visual.id);
          setRemote(previous => previous?.id === visual.id ? visual : previous);
          if (!followup) return;
          remoteReplayTimers.current.set(followup.id, setTimeout(() => {
            setRemote(previous => previous?.id === visual.id ? { ...followup, total: undefined, transforms: undefined } : previous);
            remoteReplayTimers.current.set(followup.id, setTimeout(() => {
              setRemote(previous => previous?.id === followup.id ? followup : previous);
              remoteReplayTimers.current.delete(followup.id);
            }, 1600));
          }, 900));
        }, followup ? 1600 : 5000));
      });
      unregister = registerBridge({ transport, identity,
        onDamage: event => runConcentration(event, perform, publishAction),
        perform: (plan, request) => request.playerId === id
          ? runTrial(plan, request, perform, publishAction, role === "GM") : perform(plan, request),
        deliverToGm: async (request, response, gms) => {
        const relay = await privateRelay;
        const visual = lastVisual.current;
        const matches = visual?.id === response.rollId || visual?.previous?.id === response.rollId;
        const entries = readHistory(historyStorage.current);
        function forRelay(roll: VisualMessage): VisualMessage {
          const record = entries.find(entry => entry.id === roll.id);
          return {
            ...roll,
            history: record?.action ? { ...record, trial: undefined } : roll.history,
            previous: roll.previous ? forRelay(roll.previous) : undefined,
          };
        }
        await relay.send({ source: request.source, response, visual: matches && visual ? forRelay(visual) : undefined }, gms);
      }, onError: error => console.error("Dice Forge bridge", error) });
    })().catch(error => console.error("Dice Forge initialization", error));
    return () => {
      disposed = true; unregister?.(); offVisual?.(); offReplay?.(); offAction?.(); offCombat?.(); closePrivate?.();
      fail(new Error("Dice Forge закрылся"));
      for (const timer of remoteReplayTimers.current.values()) clearTimeout(timer);
      remoteReplayTimers.current.clear();
      saveVisuals.current.clear();
    };
  }, [perform, fail, publishEntry, publishAction, rememberSave]);

  return <Box component="div" sx={{ position: "fixed", inset: 0, pointerEvents: "none", background: "transparent", overflow: "hidden" }}>
    {active && active.dice.length > 0 && <Box component="div" sx={{
      position: "absolute", inset: 0,
      animation: active.total === undefined ? "none" : "dice-fade " + SHOW_TIME + "ms linear forwards",
      "@keyframes dice-fade": { "0%, 80%": { opacity: 1 }, "100%": { opacity: 0 } },
    }}>
      {active.previous && <DiceOverlay key={active.previous.id} wire={active.previous} />}
      <DiceOverlay key={active.id} wire={active} onFinish={isLocal ? handleFace : undefined} />
    </Box>}
  </Box>;
}
