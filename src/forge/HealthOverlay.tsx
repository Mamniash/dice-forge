import OBR, { isImage, type Image, type Item, type Vector2 } from "@owlbear-rodeo/sdk";
import { useEffect, useState } from "react";
import { healthChanges } from "./healthChanges";
import "./healthOverlay.css";

interface Float {
  id: number;
  tokenId: string;
  delta: number;
  anchor: Vector2;
  lane: number;
}

function imageTop(token: Image, dpi: number): Vector2 {
  const factor = dpi / token.grid.dpi;
  const { width, height } = token.image;
  const { offset } = token.grid;
  const dx = (width / 2 - offset.x) * factor * token.scale.x;
  const dy = (height / 2 - offset.y) * factor * token.scale.y;
  const radians = token.rotation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const halfHeight = factor * (Math.abs(width * token.scale.x * sin) + Math.abs(height * token.scale.y * cos)) / 2;
  return {
    x: token.position.x + dx * cos - dy * sin,
    y: token.position.y + dx * sin + dy * cos - halfHeight,
  };
}

async function tokenTop(token: Item, dpi: number): Promise<Vector2> {
  if (isImage(token) && token.grid.dpi > 0) return imageTop(token, dpi);
  const bounds = await OBR.scene.items.getItemBounds([token.id]);
  return { x: bounds.center.x, y: bounds.min.y };
}

function useHealthFloats() {
  const [floats, setFloats] = useState<Float[]>([]);
  useEffect(() => {
    let generation = 0;
    let sequence = 0;
    let previous = new Map<string, number>();
    let latest: Item[] = [];
    let offItems: (() => void) | undefined;
    function reset(ready: boolean) {
      const scene = ++generation;
      offItems?.();
      previous = new Map();
      setFloats([]);
      if (!ready) return;
      let dpi = 0;
      const grid = OBR.scene.grid.getDpi().then(value => { dpi = value; return value; });
      let initialized = false;
      function update(items: Item[]) {
        if (scene !== generation) return;
        latest = items;
        const { current, changes } = healthChanges(previous, items);
        previous = current;
        initialized = true;
        setFloats(active => {
          if (!active.length) return active;
          return active.filter(entry => current.has(entry.tokenId)).map(entry => {
            const token = items.find(item => item.id === entry.tokenId);
            if (!token || !isImage(token) || token.grid.dpi <= 0 || !dpi) return entry;
            return { ...entry, anchor: imageTop(token, dpi) };
          });
        });
        for (const { token, delta } of changes) {
          const id = ++sequence;
          void grid.then(value => tokenTop(latest.find(item => item.id === token.id) ?? token, value)).then(anchor => {
            if (scene !== generation || !previous.has(token.id)) return;
            setFloats(active => {
              const used = active.filter(entry => entry.tokenId === token.id).map(entry => entry.lane);
              let lane = 0;
              while (used.includes(lane)) lane++;
              return [...active, { id, tokenId: token.id, delta, anchor, lane }];
            });
          }).catch(console.warn);
        }
      }
      offItems = OBR.scene.items.onChange(update);
      void OBR.scene.items.getItems().then(items => {
        if (!initialized) update(items);
      }).catch(console.warn);
    }
    const offReady = OBR.scene.onReadyChange(reset);
    void OBR.scene.isReady().then(ready => { if (!generation) reset(ready); }).catch(console.warn);
    return () => {
      generation++;
      offReady();
      offItems?.();
    };
  }, []);
  return { floats, setFloats };
}

export function HealthOverlay() {
  const { floats, setFloats } = useHealthFloats();
  const active = floats.length > 0;
  const [view, setView] = useState<{ origin: Vector2; scale: number }>();
  useEffect(() => {
    if (!active) {
      setView(undefined);
      return;
    }
    let disposed = false;
    let timer: number;
    const stop = () => {
      if (!disposed) setFloats([]);
    };
    // One projection for all affected tokens, only while numbers are on screen.
    async function project() {
      const [origin, scale] = await Promise.all([
        OBR.viewport.transformPoint({ x: 0, y: 0 }), OBR.viewport.getScale(),
      ]);
      if (disposed) return;
      setView(old => old?.scale === scale && old.origin.x === origin.x && old.origin.y === origin.y
        ? old : { origin, scale });
      timer = window.setTimeout(() => void project().catch(stop), 32);
    }
    void project().catch(stop);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [active, setFloats]);

  if (!view) return null;
  return <div className="df-health-overlay" aria-hidden="true">
    {floats.map(({ id, anchor, delta, lane }) => {
      const x = view.origin.x + anchor.x * view.scale;
      const y = view.origin.y + anchor.y * view.scale;
      const offset = Math.ceil(lane / 2) * (lane % 2 ? -46 : 46);
      return <div key={id} className="df-health-anchor" style={{ left: x + offset, top: y }}>
        <span className={delta < 0 ? "df-health-loss" : "df-health-gain"}
          onAnimationEnd={() => setFloats(old => old.filter(entry => entry.id !== id))}>
          {delta < 0 ? "−" : "+"}{Math.abs(delta)}
        </span>
      </div>;
    })}
  </div>;
}
