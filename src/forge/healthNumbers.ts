import OBR, { buildText, isImage, type Image, type Item, type Text, type Vector2 } from "@owlbear-rodeo/sdk";
import { healthChanges, healthMotion } from "./healthChanges";

interface FloatingNumber {
  text: Text;
  start: number;
  top: Vector2;
  lane: number;
  dpi: number;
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

function createNumber(token: Item, delta: number, top: Vector2, dpi: number, lane: number) {
  const size = Math.round(dpi * 0.32);
  const label = (delta < 0 ? "−" : "+") + Math.abs(delta);
  const width = Math.ceil(size * (label.length * 0.7 + 0.4));
  const height = Math.ceil(size * 1.3);
  const offset = Math.ceil(lane / 2) * (lane % 2 ? -1 : 1) * dpi * 0.55;
  const text = buildText()
    .plainText(label).textType("PLAIN").fontSize(size).fontWeight(700).lineHeight(1)
    .width(width).height(height).textAlign("CENTER").textAlignVertical("MIDDLE")
    .fillColor(delta < 0 ? "#ff535e" : "#56ef91")
    .strokeColor("#151420").strokeWidth(size * 0.12)
    .position({ x: top.x + offset - width / 2, y: top.y - height })
    .attachedTo(token.id).disableAttachmentBehavior(["ROTATION", "SCALE", "COPY"])
    .layer("POINTER").locked(true).disableHit(true).build();
  return { text, start: performance.now(), top, lane, dpi };
}

export function registerHealthNumbers() {
  let offItems: (() => void) | undefined;
  let generation = 0;
  let frame = 0;
  const active = new Map<string, FloatingNumber>();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function reset(ready: boolean) {
    const scene = ++generation;
    offItems?.();
    cancelAnimationFrame(frame);
    frame = 0;
    active.clear();
    if (!ready) return;

    const grid = OBR.scene.grid.getDpi();
    let previous = new Map<string, number>();
    let initialized = false;
    let latest = new Map<string, Item>();

    function schedule() {
      if (!frame && active.size && scene === generation) {
        frame = requestAnimationFrame(now => void animate(now).catch(console.warn));
      }
    }

    async function animate(now: number) {
      const expired: string[] = [];
      const moving: Text[] = [];
      const fading: Text[] = [];
      const motions = new Map<string, NonNullable<ReturnType<typeof healthMotion>>>();
      for (const [id, entry] of active) {
        const { text, start } = entry;
        const motion = healthMotion(now - start, entry.dpi, reducedMotion.matches);
        if (!motion || !text.attachedTo || !previous.has(text.attachedTo)) {
          active.delete(id);
          expired.push(id);
          continue;
        }
        motions.set(id, motion);
        (motion.opacity === 1 ? moving : fading).push(text);
      }

      // The scene handles camera transforms. Only the rise and fade change per frame.
      function advance(items: Text[]) {
        for (const item of items) {
          const entry = active.get(item.id)!;
          const motion = motions.get(item.id)!;
          const token = latest.get(item.attachedTo!);
          const top = token && isImage(token) && token.grid.dpi > 0 ? imageTop(token, entry.dpi) : entry.top;
          item.position.x = entry.text.position.x + top.x - entry.top.x;
          item.position.y = entry.text.position.y + top.y - entry.top.y - motion.rise;
          item.text.style.fillOpacity = motion.opacity;
          item.text.style.strokeOpacity = motion.opacity;
        }
      }
      try {
        await Promise.all([
          expired.length && OBR.scene.local.deleteItems(expired),
          moving.length && OBR.scene.local.updateItems(moving, advance, true),
          fading.length && OBR.scene.local.updateItems(fading, advance),
        ]);
      } finally {
        if (scene === generation) {
          frame = 0;
          schedule();
        }
      }
    }

    async function show(token: Item, delta: number) {
      const dpi = await grid;
      const top = await tokenTop(token, dpi);
      if (scene !== generation || !previous.has(token.id)) return;
      const used = new Set([...active.values()].filter(item => item.text.attachedTo === token.id).map(item => item.lane));
      let lane = 0;
      while (used.has(lane)) lane++;
      const entry = createNumber(token, delta, top, dpi, lane);
      active.set(entry.text.id, entry);
      try {
        await OBR.scene.local.addItems([entry.text]);
        if (scene !== generation) return;
        entry.start = performance.now();
        schedule();
      } catch (error) {
        active.delete(entry.text.id);
        throw error;
      }
    }

    function update(items: Item[]) {
      if (scene !== generation) return;
      latest = new Map(items.map(item => [item.id, item]));
      const { current, changes } = healthChanges(previous, items);
      previous = current;
      initialized = true;
      for (const { token, delta } of changes) void show(token, delta).catch(console.warn);
    }
    offItems = OBR.scene.items.onChange(update);
    void OBR.scene.items.getItems().then(items => {
      if (!initialized) update(items);
    }).catch(console.warn);
  }

  OBR.scene.onReadyChange(reset);
  void OBR.scene.isReady().then(ready => { if (!generation) reset(ready); }).catch(console.warn);
}
