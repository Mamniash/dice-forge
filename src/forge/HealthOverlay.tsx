import OBR, { isImage, type Image, type Item, type Vector2 } from "@owlbear-rodeo/sdk";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { healthChanges, replaceHealthNumber, type HealthDelta, type Health } from "./healthChanges";
import { conditionLayout, Badge } from "./conditionLayout";
import { conditionIcon } from "./conditionIcons";
import "./healthOverlay.css";

interface TokenTop extends Vector2 {
  size: number;
}

interface FloatingNumber {
  id: number;
  tokenId: string;
  values: HealthDelta[];
  top: TokenTop;
}

function imageTop(token: Image, dpi: number): TokenTop {
  const factor = dpi / token.grid.dpi;
  const { width, height } = token.image;
  const { offset } = token.grid;
  const dx = (width / 2 - offset.x) * factor * token.scale.x;
  const dy = (height / 2 - offset.y) * factor * token.scale.y;
  const radians = token.rotation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const scaledWidth = factor * width * Math.abs(token.scale.x);
  const scaledHeight = factor * height * Math.abs(token.scale.y);
  const halfHeight = (scaledWidth * Math.abs(sin) + scaledHeight * Math.abs(cos)) / 2;
  return {
    size: Math.min(scaledWidth, scaledHeight),
    x: token.position.x + dx * cos - dy * sin,
    y: token.position.y + dx * sin + dy * cos - halfHeight,
  };
}

async function tokenTop(token: Item, dpi: number): Promise<TokenTop> {
  if (isImage(token) && token.grid.dpi > 0) return imageTop(token, dpi);
  const bounds = await OBR.scene.items.getItemBounds([token.id]);
  return { x: bounds.center.x, y: bounds.min.y, size: Math.min(bounds.width, bounds.height) };
}

export function HealthOverlay() {
  const [numbers, setNumbers] = useState<FloatingNumber[]>([]);
  const layer = useRef<HTMLDivElement>(null);
  const [badges, setBadges] = useState<Badge[]>([]);
  const active = numbers.length > 0 || badges.length > 0;
  useEffect(() => {
    let generation = 0;
    let sequence = 0;
    let offItems: (() => void) | undefined;
    function reset(ready: boolean) {
      const scene = ++generation;
      offItems?.();
      setNumbers([]);
      setBadges([]);
      if (!ready) return;
      let dpi = 0;
      let latest: Item[] = [];
      const grid = OBR.scene.grid.getDpi().then(value => {
        dpi = value;
        if (scene === generation) setBadges(conditionLayout(latest, dpi));
        return value;
      });
      let previous = new Map<string, Health>();
      let initialized = false;
      const pending = new Map<string, number>();
      function update(items: Item[]) {
        if (scene !== generation) return;
        latest = items;
        if (dpi) setBadges(conditionLayout(items, dpi));
        const { current, changes } = healthChanges(previous, items);
        previous = current;
        initialized = true;
        setNumbers(old => {
          if (!old.length) return old;
          return old.filter(entry => current.has(entry.tokenId)).map(entry => {
            const token = items.find(item => item.id === entry.tokenId);
            if (!token || !isImage(token) || !dpi || token.grid.dpi <= 0) return entry;
            const top = imageTop(token, dpi);
            return top.x === entry.top.x && top.y === entry.top.y && top.size === entry.top.size ? entry : { ...entry, top };
          });
        });
        for (const { token, values } of changes) {
          const id = ++sequence;
          pending.set(token.id, id);
          void grid.then(value => tokenTop(token, value)).then(top => {
            if (scene !== generation || !previous.has(token.id) || pending.get(token.id) !== id) return;
            pending.delete(token.id);
            setNumbers(old => replaceHealthNumber(old, { id, tokenId: token.id, values, top }));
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
    return () => { generation++; offReady(); offItems?.(); };
  }, []);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let frame = 0;
    // The browser runs each number's animation independently of these camera samples.
    async function project() {
      const [origin, scale] = await Promise.all([
        OBR.viewport.transformPoint({ x: 0, y: 0 }), OBR.viewport.getScale(),
      ]);
      if (stopped || !layer.current) return;
      const style = layer.current.style;
      style.setProperty("--origin-x", origin.x + "px");
      style.setProperty("--origin-y", origin.y + "px");
      style.setProperty("--zoom", String(scale));
      frame = requestAnimationFrame(() => void project().catch(console.warn));
    }
    void project().catch(console.warn);
    return () => { stopped = true; cancelAnimationFrame(frame); };
  }, [active]);

  if (!active) return null;
  return <div ref={layer} className="df-health-overlay" aria-hidden="true">
    {badges.map(badge => (
      <img key={badge.token + "/" + badge.id} src={conditionIcon(badge.id)} alt=""
        className="df-condition-badge" style={{
          "--world-x": badge.x + "px", "--world-y": badge.y + "px", "--token-size": badge.size + "px",
        } as CSSProperties} />
    ))}
    {numbers.map(({ id, top, values }) => (
      <div key={id} className="df-health-anchor" style={{
        "--world-x": top.x + "px", "--world-y": top.y + "px", "--token-size": top.size + "px",
      } as CSSProperties}>
        {values.map(({ kind, delta }, index) => (
          <span key={kind} className={`df-health-${kind} df-health-${delta < 0 ? "loss" : "gain"}`}
            onAnimationEnd={index === values.length - 1
              ? () => setNumbers(old => old.filter(entry => entry.id !== id)) : undefined}>
            {delta < 0 ? "−" : "+"}{Math.abs(delta)}
          </span>
        ))}
      </div>
    ))}
  </div>;
}
