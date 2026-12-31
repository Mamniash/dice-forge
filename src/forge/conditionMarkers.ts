import OBR, { type Path, buildPath, Command, Item, PathCommand } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { readConditions, syncHeroConditions, undoKey } from "./conditions";
import { forge, stat } from "./trialRules";
import { Badge, conditionLayout } from "./conditionLayout";
import { conditionArt } from "./conditionIcons";

const marker = getPluginId("condition-icon");
const circle: PathCommand[] = [
  [Command.MOVE, 15, 0],
  [Command.CUBIC, 15, 8.28, 8.28, 15, 0, 15],
  [Command.CUBIC, -8.28, 15, -15, 8.28, -15, 0],
  [Command.CUBIC, -15, -8.28, -8.28, -15, 0, -15],
  [Command.CUBIC, 8.28, -15, 15, -8.28, 15, 0],
  [Command.CLOSE],
];

function buildBadge(badge: Badge, key: string) {
  const scale = badge.size / 32;
  const { background, color, accent, body, detail } = conditionArt(badge.id);
  const path = (part: string, z: number) => buildPath()
    .position({ x: badge.x, y: badge.y }).scale({ x: scale, y: scale })
    .layer("POINTER").attachedTo(badge.token).disableAttachmentBehavior(["ROTATION", "COPY"])
    .locked(true).disableHit(true).disableAutoZIndex(true).zIndex(z)
    .strokeColor(color).strokeOpacity(1).metadata({ [marker]: key + part });
  const symbol = (commands: PathCommand[]) => commands.map(([op, ...points]) =>
    [op, ...points.map(n => n - 12)] as PathCommand);
  return [
    path("/base", 10).commands(circle).fillColor(background).fillOpacity(1).strokeWidth(1.5).build(),
    path("/symbol", 11).commands(symbol(body)).fillRule("evenodd").fillColor(color).strokeOpacity(0).build(),
    path("/detail", 12).commands(symbol(detail)).fillRule("evenodd").fillColor(accent).strokeOpacity(0).build(),
  ];
}

export async function registerConditions() {
  await OBR.contextMenu.create({
    id: getPluginId("conditions-menu"),
    icons: [{
      icon: "/conditions.svg", label: "Состояния",
      filter: { min: 1, max: 1, roles: ["GM"], every: [{ key: "layer", value: "CHARACTER" }] },
    }],
    async onClick({ items, selectionBounds }) {
      const { x, y } = await OBR.viewport.transformPoint({
        x: selectionBounds.max.x, y: selectionBounds.center.y,
      });
      await OBR.popover.open({
        id: getPluginId("condition-panel"),
        url: "/background.html?view=conditions&token=" + encodeURIComponent(items[0].id),
        width: 344, height: 452, hidePaper: true,
        anchorReference: "POSITION", anchorPosition: { left: x + 8, top: y },
        transformOrigin: { horizontal: "LEFT", vertical: "CENTER" },
      });
    },
  });
  let gm = await OBR.player.getRole() === "GM";
  OBR.player.onChange(player => { gm = player.role === "GM"; });
  let stop: (() => void) | undefined;
  let generation = 0;
  function reset(ready: boolean) {
    const scene = ++generation;
    stop?.();
    if (!ready) return;
    let previous = new Map<string, { hp: number; undo: unknown }>();
    let initialized = false;
    const current = new Map<string, { badge: Badge; paths: Path[]; opacity: number }>();
    let first = true;
    let latest: Item[] = [];
    let dpi = 0;
    let pending = false;
    let queue = Promise.all([
      OBR.scene.grid.getDpi(), OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
    ]).then(([value, stale]) => { dpi = value;
      if (scene === generation && stale.length) return OBR.scene.local.deleteItems(stale.map(item => item.id)); }).catch(console.error);

    async function redraw() {
      pending = false;
      if (scene !== generation || !dpi) return;
      const wanted = new Map(conditionLayout(latest, dpi).map(b => [b.token + "/" + b.id, b]));
      const add: Path[] = [];
      for (const [key, badge] of wanted) {
        if (current.has(key)) continue;
        const paths = buildBadge(badge, key);
        const opacity = first ? 1 : 0;
        if (!first) {
          for (const path of paths) {
            path.style.fillOpacity = path.style.strokeOpacity = 0;
            path.scale = { x: badge.size / 40, y: badge.size / 40 };
          }
        }
        current.set(key, { badge, paths, opacity });
        add.push(...paths);
      }
      first = false;
      if (add.length) await OBR.scene.local.addItems(add);
      if (scene !== generation) return;

      const changes = [...current].filter(([key, item]) => {
        const next = wanted.get(key);
        return !next || item.opacity !== 1 || next.angle !== item.badge.angle ||
          next.radiusX !== item.badge.radiusX || next.radiusY !== item.badge.radiusY;
      });
      if (!changes.length) return;
      const start = performance.now();
      const tokens = new Set(latest.filter(item => item.visible !== false).map(item => item.id));
      for (const [key, item] of changes) {
        if (!tokens.has(item.badge.token)) current.delete(key);
      }
      const active = changes.filter(([key]) => current.has(key));
      const remove = changes.filter(([key]) => !current.has(key)).flatMap(([, item]) => item.paths.map(p => p.id));
      if (remove.length) await OBR.scene.local.deleteItems(remove);
      if (!active.length) return;
      const ids = active.flatMap(([, item]) => item.paths.map(p => p.id));
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const offset = (b: Badge) => ({ x: b.radiusX * Math.cos(b.angle), y: b.radiusY * Math.sin(b.angle) });
      let previousProgress = 0;
      while (scene === generation && previousProgress < 1) {
        const now = reduced ? start + 145 : await new Promise<number>(resolve => requestAnimationFrame(resolve));
        if (scene !== generation) return;
        const progress = 1 - Math.pow(1 - Math.min(1, Math.max(0, now - start) / 145), 2);
        const delta = progress - previousProgress;
        await OBR.scene.local.updateItems<Path>(ids, paths => {
          const byId = new Map(paths.map(path => [path.id, path]));
          for (const [key, item] of active) {
            const next = wanted.get(key);
            const from = offset(item.badge);
            const to = next ? offset(next) : from;
            const opacity = item.opacity + ((next ? 1 : 0) - item.opacity) * progress;
            const size = item.badge.size + ((next?.size ?? item.badge.size) - item.badge.size) * progress;
            const scale = size / 32 * (.8 + .2 * opacity);
            for (const part of item.paths) {
              const path = byId.get(part.id);
              if (!path) continue;
              path.position.x += (to.x - from.x) * delta;
              path.position.y += (to.y - from.y) * delta;
              path.scale = { x: scale, y: scale };
              path.style.fillOpacity = opacity;
              path.style.strokeOpacity = part === item.paths[0] ? opacity : 0;
            }
          }
        }, true);
        previousProgress = progress;
      }
      if (scene !== generation) return;
      const expired: string[] = [];
      for (const [key, item] of active) {
        const next = wanted.get(key);
        if (next) {
          item.badge = next;
          item.opacity = 1;
        } else {
          expired.push(...item.paths.map(p => p.id));
          current.delete(key);
        }
      }
      if (expired.length) await OBR.scene.local.deleteItems(expired);
    }

    function update(items: Item[]) {
      if (scene !== generation) return;
      initialized = true;
      latest = items;
      if (!pending) {
        pending = true;
        queue = queue.then(redraw).catch(console.error);
      }
      const next = new Map<string, { hp: number; undo: unknown }>();
      const changes = new Map<string, { before?: number; hp: number; undo: boolean }>();
      for (const token of items) {
        if (token.layer !== "CHARACTER") continue;
        const metadata = token.metadata;
        const hp = stat(metadata[forge + "Z005"]);
        if (hp === undefined || !metadata[forge + "name"]) continue;
        const old = previous.get(token.id);
        const undo = metadata[undoKey];
        next.set(token.id, { hp, undo });
        if ((hp === 0 && old && old.hp > 0) || (hp > 0 && old?.hp === 0) ||
            (hp > 0 && readConditions(metadata).unconscious?.includes("zero-hp"))) {
          changes.set(token.id, { before: old?.hp, hp, undo: undo !== old?.undo });
        }
      }
      previous = next;
      if (gm && changes.size) {
        queue = queue.then(async () => {
          if (scene !== generation || !gm) return;
          await OBR.scene.items.updateItems([...changes.keys()], tokens => {
            for (const token of tokens) {
              const change = changes.get(token.id)!;
              if (stat(token.metadata[forge + "Z005"]) !== change.hp) continue;
              syncHeroConditions(token.metadata, change.before, change.undo);
            }
          });
        }).catch(console.error);
      }
    }

    stop = OBR.scene.items.onChange(update);
    void OBR.scene.items.getItems().then(items => { if (!initialized) update(items); }).catch(console.error);
  }
  OBR.scene.onReadyChange(reset);
  const ready = await OBR.scene.isReady();
  if (!generation) reset(ready);
}
