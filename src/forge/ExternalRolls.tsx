import OBR, { Player } from "@owlbear-rodeo/sdk";
import { Canvas } from "@react-three/fiber";
import { Environment, PerspectiveCamera } from "@react-three/drei";
import { Box, Paper, Typography } from "@mui/material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DiceRoll } from "../dice/DiceRoll";
import { Tray } from "../tray/Tray";
import { TraySuspense } from "../tray/TraySuspense";
import { AudioListenerProvider } from "../audio/AudioListenerProvider";
import { DiceThrower } from "../helpers/DiceThrower";
import { getPluginId } from "../plugin/getPluginId";
import { DiceTransform } from "../types/DiceTransform";
import environment from "../environment.hdr";
import { registerBridge, RollRequest, Transport } from "./bridge";
import { evaluateNotation, RollPlan, RollResult } from "./notation";
import { createPrivateRelay } from "./privateRelay";
import { decodeVisual, encodeThrows, encodeTransforms, selectedStyle, VisualMessage } from "./visual";

const VISUAL = getPluginId("external-visual");
const SHOW_TIME = 6500;
const ROLL_TIMEOUT = 25000;
export const FORMULA_HISTORY = getPluginId("formula-history");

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

function saveHistory(result: RollResult, request: RollRequest) {
  try {
    const history = JSON.parse(localStorage.getItem(FORMULA_HISTORY) || "[]");
    const entry = { notation: result.diceNotation, total: result.totalValue, summary: result.rollSummary, target: request.rollTarget, timestamp: Date.now() };
    localStorage.setItem(FORMULA_HISTORY, JSON.stringify([entry, ...(Array.isArray(history) ? history : [])].slice(0, 30)));
  } catch (error) { console.warn("Dice Forge history", error); }
}

function VisualTray({ wire, onFinish }: { wire: VisualMessage; onFinish?: (id: string, value: number, transform: DiceTransform) => void }) {
  const data = useMemo(() => decodeVisual(wire), [wire]);
  return (
    <Paper elevation={10} sx={{ position: "absolute", right: 12, bottom: 12, width: 332, overflow: "hidden", borderRadius: 2, zIndex: 5 }}>
      <Box component="div" sx={{ p: 1.1, bgcolor: "background.default", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Typography noWrap variant="subtitle2" title={wire.name}>{wire.name}</Typography>
        <Typography variant="caption" color="text.secondary">{wire.private ? "Скрытый бросок" : "Dice Forge"}</Typography>
      </Box>
      {wire.dice.length > 0 && <Box component="div" sx={{ height: 300, position: "relative", bgcolor: "#242b39" }}>
        <TraySuspense>
          <Canvas frameloop="demand">
            <AudioListenerProvider volume={0.45}>
              <Environment files={environment} />
              <Tray />
              <DiceRoll key={wire.id} roll={data.roll} rollThrows={data.throws} finishedTransforms={data.transforms} onRollFinished={onFinish} />
              <PerspectiveCamera makeDefault fov={34} position={[0, 4.5, 0]} rotation={[-Math.PI / 2, 0, 0]} />
            </AudioListenerProvider>
          </Canvas>
        </TraySuspense>
      </Box>}
      <Box component="div" sx={{ px: 1.3, py: 0.8, bgcolor: "background.paper", minHeight: 34 }}>
        <Typography variant="subtitle1" fontWeight={700} textAlign="center" title={wire.summary}>
          {wire.total === undefined ? "Бросок…" : wire.total}
        </Typography>
        {wire.summary && <Typography variant="caption" component="div" sx={{ maxHeight: 50, overflow: "auto", wordBreak: "break-word" }}>{wire.summary}</Typography>}
      </Box>
    </Paper>
  );
}

export function ExternalRolls({ onVisibilityChange }: { onVisibilityChange: (visible: boolean) => void }) {
  const [local, setLocal] = useState<VisualMessage | null>(null);
  const [remote, setRemote] = useState<VisualMessage | null>(null);
  const pending = useRef<PendingRoll | null>(null);
  const lastVisual = useRef<VisualMessage | undefined>();
  const active = local && local.total === undefined ? local : remote || local;
  const isLocal = active === local;

  useEffect(() => onVisibilityChange(Boolean(active)), [Boolean(active), onVisibilityChange]);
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
      const visual: VisualMessage = { ...current.wire, transforms: encodeTransforms(current.plan.physical, current.transforms), total: result.totalValue, summary: result.rollSummary.slice(0, 1000) };
      lastVisual.current = visual;
      setLocal(visual);
      if (current.request.rollTarget === "everyone") await OBR.broadcast.sendMessage(VISUAL, visual, { destination: "ALL" });
      saveHistory(result, current.request);
      current.resolve(result);
    } catch (error) {
      setLocal(null);
      current.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }, []);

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
    const throws = Object.fromEntries(plan.physical.map((d, i) => [d.id, thrower.getDiceThrow(i)]));
    const wire: VisualMessage = { id: request.rollId, name: request.rollAs || request.playerName || "Dice Forge", style: selectedStyle(), dice: plan.physical,
      throws: encodeThrows(plan.physical, throws), private: request.rollTarget !== "everyone" };
    return new Promise((resolve, reject) => {
      pending.current = { wire, request, plan, faces: {}, transforms: {}, resolve, reject, timer: setTimeout(() => fail(new Error("3D-бросок не завершился вовремя")), ROLL_TIMEOUT) };
      setRemote(null);
      setLocal(wire);
      const announce = request.rollTarget === "everyone" ? OBR.broadcast.sendMessage(VISUAL, wire, { destination: "ALL" }) : Promise.resolve();
      void announce.then(() => { if (!plan.physical.length) void finish(); }).catch(error => fail(error instanceof Error ? error : new Error(String(error))));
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
      const transport: Transport = {
        on: (channel, handler) => OBR.broadcast.onMessage(channel, handler),
        send: (channel, data, destination) => OBR.broadcast.sendMessage(channel, data, { destination }),
        players: async () => (await OBR.party.getPlayers()).map((p: Player) => ({ id: p.id, connectionId: p.connectionId, name: p.name, role: p.role })),
      };
      const privateRelay = createPrivateRelay(identity, payload => {
        if (payload.visual) {
          try { decodeVisual(payload.visual); setRemote(payload.visual); } catch (error) { console.error(error); }
        } else OBR.notification.show(`${payload.response.playerName}: ${payload.response.result.totalValue}`, "INFO");
      }).then(relay => { if (disposed) relay.close(); else closePrivate = relay.close; return relay; });
      void privateRelay.catch(error => console.warn("Dice Forge private channel", error));
      offVisual = OBR.broadcast.onMessage(VISUAL, ({ data, connectionId: sender }) => {
        if (sender === connectionId || !data || typeof data !== "object") return;
        const message = data as VisualMessage;
        if (message.private) return;
        try { decodeVisual(message); setRemote(message); } catch (error) { console.warn("Dice Forge visual", error); }
      });
      unregister = registerBridge({ transport, identity, perform, deliverToGm: async (request, response, gms) => {
        const relay = await privateRelay;
        await relay.send({ source: request.source, response, visual: lastVisual.current }, gms);
      }, onError: error => console.error("Dice Forge bridge", error) });
    })().catch(error => console.error("Dice Forge initialization", error));
    return () => { disposed = true; unregister?.(); offVisual?.(); closePrivate?.(); fail(new Error("Dice Forge закрылся")); };
  }, [perform, fail]);

  return active ? <VisualTray key={active.id} wire={active} onFinish={isLocal ? handleFace : undefined} /> : null;
}
