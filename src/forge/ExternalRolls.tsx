import OBR, { Player } from "@owlbear-rodeo/sdk";
import { Canvas, useThree } from "@react-three/fiber";
import { Environment, OrthographicCamera } from "@react-three/drei";
import { Box, Paper, Stack, Typography } from "@mui/material";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DiceRoll } from "../dice/DiceRoll";
import { AudioListenerProvider } from "../audio/AudioListenerProvider";
import { DiceThrower, randomLinearVelocity } from "../helpers/DiceThrower";
import { getPluginId } from "../plugin/getPluginId";
import { DiceTransform } from "../types/DiceTransform";
import environment from "../environment.hdr";
import { registerBridge, RollRequest, Transport } from "./bridge";
import { evaluateNotation, RollPlan, RollResult } from "./notation";
import { createPrivateRelay } from "./privateRelay";
import { decodeVisual, encodeThrows, encodeTransforms, selectedStyle, VisualMessage } from "./visual";
import { HistoryEntry, historyKey, isHistoryEntry, recordHistory } from "./history";

const VISUAL = getPluginId("external-visual");
const SHOW_TIME = 2600;
const TOAST_TIME = 6500;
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
  const zoom = Math.min(size.width / 4.65, size.height / 2.65);
  return <OrthographicCamera manual makeDefault position={[0, 5, 0]} rotation={[-Math.PI / 2, 0, 0]}
    left={-size.width / 2} right={size.width / 2} top={size.height / 2} bottom={-size.height / 2} zoom={zoom} near={0.1} far={20} />;
}

function DiceOverlay({ wire, onFinish }: { wire: VisualMessage; onFinish?: (id: string, value: number, transform: DiceTransform) => void }) {
  const data = useMemo(() => decodeVisual(wire), [wire]);
  return <Box component="div" data-testid="dice-overlay" sx={{
    position: "absolute", inset: 0, pointerEvents: "none", background: "transparent",
    animation: wire.total === undefined ? "none" : "dice-fade 2.6s linear forwards",
    "@keyframes dice-fade": { "0%, 74%": { opacity: 1 }, "100%": { opacity: 0 } },
  }}>
    <Canvas frameloop="demand" shadows gl={{ alpha: true, antialias: true }} dpr={[1, 1.5]}>
      <Suspense fallback={null}>
        <ArenaCamera />
        <AudioListenerProvider autoStart volume={0.45}>
          <Environment files={environment} />
          <ambientLight intensity={0.3} />
          <directionalLight position={[-3, 5, 2]} intensity={0.7} castShadow shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-3} shadow-camera-right={3} shadow-camera-top={2} shadow-camera-bottom={-2} shadow-bias={-0.0005} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
            <planeGeometry args={[9, 6]} />
            <shadowMaterial transparent opacity={0.24} depthWrite={false} />
          </mesh>
          <DiceRoll key={wire.id} arena roll={data.roll} rollThrows={data.throws} finishedTransforms={data.transforms} onRollFinished={onFinish} />
        </AudioListenerProvider>
      </Suspense>
    </Canvas>
  </Box>;
}

function ResultToasts({ entries }: { entries: HistoryEntry[] }) {
  return <Stack data-testid="result-toasts" spacing={0.8} sx={{
    position: "absolute", bottom: 76, left: 18, width: 280, maxWidth: "calc(100vw - 36px)", pointerEvents: "none",
  }}>
    {entries.map(entry => <Paper key={entry.id} elevation={5} sx={{ borderRadius: 2, px: 1.5, py: 1, overflow: "hidden", borderLeft: "3px solid", borderColor: "primary.main", bgcolor: "background.paper" }}>
      <Stack direction="row" gap={1} alignItems="center">
        <Box component="div" sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle2" noWrap>{entry.name}</Typography>
          <Typography color="text.secondary" variant="caption" noWrap display="block">{entry.notation}</Typography>
          {entry.target !== "everyone" && <Typography color="text.secondary" variant="caption">Скрытый бросок</Typography>}
        </Box>
        <Typography variant="h5" fontWeight={700}>{entry.total}</Typography>
      </Stack>
    </Paper>)}
  </Stack>;
}

// Runs in an always-available, click-through Owlbear modal. The room remains interactive.
export function ExternalRolls() {
  const [local, setLocal] = useState<VisualMessage | null>(null);
  const [remote, setRemote] = useState<VisualMessage | null>(null);
  const [toasts, setToasts] = useState<HistoryEntry[]>([]);
  const pending = useRef<PendingRoll | null>(null);
  const lastVisual = useRef<VisualMessage | undefined>();
  const historyStorage = useRef("");
  const toastTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const remoteReplayTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const active = local || remote;
  const isLocal = active === local;

  const publishEntry = useCallback((entry: HistoryEntry) => {
    if (historyStorage.current) recordHistory(historyStorage.current, entry);
    setToasts(entries => [entry, ...entries.filter(item => item.id !== entry.id)].slice(0, 3));
    clearTimeout(toastTimers.current.get(entry.id));
    toastTimers.current.set(entry.id, setTimeout(() => {
      setToasts(entries => entries.filter(item => item.id !== entry.id));
      toastTimers.current.delete(entry.id);
    }, TOAST_TIME));
  }, []);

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
      const entry: HistoryEntry = { id: current.wire.id, name: current.wire.name, notation: result.diceNotation, total: result.totalValue,
        summary: result.rollSummary, target: current.request.rollTarget, timestamp: Date.now() };
      const visual: VisualMessage = { ...current.wire, transforms: encodeTransforms(current.plan.physical, current.transforms),
        total: result.totalValue, summary: result.rollSummary.slice(0, 1000), history: entry };
      lastVisual.current = visual;
      setLocal(visual);
      publishEntry(entry);
      if (current.request.rollTarget === "everyone") {
        // A failed visual update must not discard a valid mechanical result.
        await OBR.broadcast.sendMessage(VISUAL, visual, { destination: "ALL" }).catch(error => console.warn("Dice Forge visual", error));
      }
      current.resolve(result);
    } catch (error) {
      setLocal(null);
      current.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }, [publishEntry]);

  const handleFace = useCallback((id: string, value: number, transform: DiceTransform) => {
    const current = pending.current;
    if (!current || Object.prototype.hasOwnProperty.call(current.faces, id) || !current.plan.physical.some(d => d.id === id)) return;
    current.faces[id] = value;
    current.transforms[id] = transform;
    if (Object.keys(current.faces).length === current.plan.physical.length) void finish();
  }, [finish]);

  const perform = useCallback((plan: RollPlan, request: RollRequest): Promise<RollResult> => {
    if (pending.current) return Promise.reject(new Error("Предыдущий бросок ещё не завершён"));
    const thrower = new DiceThrower();
    const throws = Object.fromEntries(plan.physical.map((d, i) => {
      const initial = thrower.getDiceThrow(i);
      const position = { x: initial.position.x * 2.2 - 1.1, y: initial.position.y, z: initial.position.z * 1.15 };
      return [d.id, { ...initial, position, linearVelocity: randomLinearVelocity(position, 2.4) }];
    }));
    const wire: VisualMessage = { id: request.rollId, name: request.rollAs || request.playerName || "Dice Forge", style: selectedStyle(), dice: plan.physical,
      throws: encodeThrows(plan.physical, throws), private: request.rollTarget !== "everyone" };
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
    let closePrivate: (() => void) | undefined;
    void (async () => {
      const [id, connectionId, name, role] = await Promise.all([OBR.player.getId(), OBR.player.getConnectionId(), OBR.player.getName(), OBR.player.getRole()]);
      if (disposed) return;
      const identity = { id, connectionId, name, role };
      historyStorage.current = historyKey(OBR.room.id, id);
      const transport: Transport = {
        on: (channel, handler) => OBR.broadcast.onMessage(channel, handler),
        send: (channel, data, destination) => OBR.broadcast.sendMessage(channel, data, { destination }),
        players: async () => (await OBR.party.getPlayers()).map((p: Player) => ({ id: p.id, connectionId: p.connectionId, name: p.name, role: p.role })),
      };
      const privateRelay = createPrivateRelay(identity, payload => {
        const response = payload.response;
        const entry: HistoryEntry = { id: response.rollId, name: response.rollAs || response.playerName, notation: response.result.diceNotation,
          total: response.result.totalValue, summary: response.result.rollSummary, target: response.rollTarget, timestamp: Date.now() };
        publishEntry(entry);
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
          if (isHistoryEntry(message.history) && message.history.id === message.id && message.history.target === "everyone") publishEntry(message.history);
          if (message.dice.length) setRemote(message);
        } catch (error) { console.warn("Dice Forge visual", error); }
      });
      unregister = registerBridge({ transport, identity, perform, deliverToGm: async (request, response, gms) => {
        const relay = await privateRelay;
        await relay.send({ source: request.source, response, visual: lastVisual.current?.id === response.rollId ? lastVisual.current : undefined }, gms);
      }, onError: error => console.error("Dice Forge bridge", error) });
    })().catch(error => console.error("Dice Forge initialization", error));
    return () => {
      disposed = true; unregister?.(); offVisual?.(); closePrivate?.();
      fail(new Error("Dice Forge закрылся"));
      for (const timer of toastTimers.current.values()) clearTimeout(timer);
      for (const timer of remoteReplayTimers.current.values()) clearTimeout(timer);
      toastTimers.current.clear();
      remoteReplayTimers.current.clear();
    };
  }, [perform, fail, publishEntry]);

  return <Box component="div" sx={{ position: "fixed", inset: 0, pointerEvents: "none", background: "transparent", overflow: "hidden" }}>
    {active && active.dice.length > 0 && <DiceOverlay key={active.id} wire={active} onFinish={isLocal ? handleFace : undefined} />}
    <ResultToasts entries={toasts} />
  </Box>;
}
