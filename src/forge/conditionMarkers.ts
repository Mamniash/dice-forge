import OBR, { type Path, buildPath, Command, Item, PathCommand } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { readConditions, syncHeroConditions, undoKey } from "./conditions";
import { forge, stat } from "./trialRules";
import { Badge, conditionLayout } from "./conditionLayout";
import { badgeFrame, sameLayout } from "./conditionMotion";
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
    ...(detail.length ? [path("/detail", 12).commands(symbol(detail)).fillRule("evenodd").fillColor(accent).strokeOpacity(0).build()] : []),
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
    const current = new Map<string, { badge: Badge; paths: Path[] }>();
    let latest: Item[] = [];
    let dpi = 0;
    let first = true;
    let rendering = false;
    let pending = false;
    let revision = 0;
    let interrupted = false;
    let queue = Promise.resolve();
    let wanted = new Map<string, Badge>();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const local = OBR.scene.local;

    async function render() {
      if (rendering || scene !== generation || !dpi) return;
      rendering = true;
      try {
        while (pending && scene === generation) {
          pending = false;
          const version = revision;
          const instant = first || reduced.matches || interrupted;
          interrupted = false;
          first = false;
          const start = performance.now();
          const remove: string[] = [];
          const add: Path[] = [];
          const moving = new Map<string, { from?: Badge; to?: Badge; waitForSpace?: boolean }>();
          const visible = new Set(latest.filter(item => item.visible !== false).map(item => item.id));
          for (const [key, item] of current) {
            const to = wanted.get(key);
            if (!to && (!visible.has(item.badge.token) || instant ||
                [...wanted.values()].some(b => b.token === item.badge.token &&
                  Math.hypot(b.x - item.badge.x, b.y - item.badge.y) < (b.size + item.badge.size) / 2))) {
              remove.push(...item.paths.map(p => p.id));
              current.delete(key);
            } else if (!to || !sameLayout(item.badge, to)) {
              moving.set(key, { from: item.badge, to });
            }
          }
          for (const [key, badge] of wanted) {
            if (current.has(key)) continue;
            const paths = buildBadge(badge, key);
            if (!instant) {
              for (const path of paths) {
                path.style.fillOpacity = path.style.strokeOpacity = 0;
                path.scale = { x: badge.size / 40, y: badge.size / 40 };
              }
              const waitForSpace = [...current.values()].some(({ badge: other }) =>
                other.token === badge.token && Math.hypot(other.x - badge.x, other.y - badge.y) <
                  (other.size + badge.size) / 2);
              moving.set(key, { to: badge, waitForSpace });
            }
            current.set(key, { badge, paths });
            add.push(...paths);
          }
          if (remove.length) await local.deleteItems(remove);
          if (scene !== generation) return;
          if (add.length) await local.addItems(add);
          if (scene !== generation || !moving.size) continue;
          let paths = [...moving.keys()].flatMap(key => current.get(key)!.paths);
          const expired: string[] = [];
          let done = false;
          while (!done && scene === generation) {
            if (version !== revision) {
              interrupted = true;
              break;
            }
            const elapsed = performance.now() - start;
            done = instant || elapsed >= 120;
            const progress = done ? 1 : 1 - (1 - elapsed / 120) ** 2;
            const updates = new Map<string, ReturnType<typeof badgeFrame>>();
            for (const [key, { from, to, waitForSpace }] of moving) {
              const item = current.get(key)!;
              const pose = badgeFrame(from, to, waitForSpace ? Math.max(0, progress * 5 - 4) : progress);
              const target = wanted.get(key);
              if (target && to) {
                pose.x += target.x - to.x;
                pose.y += target.y - to.y;
              }
              for (const path of item.paths) updates.set(path.id, pose);
            }
            // Supplying native paths avoids a scene read for every animation frame.
            const nextPaths = paths.map(path => {
              const pose = updates.get(path.id)!;
              return {
                ...path,
                position: pose.moving ? { x: pose.x, y: pose.y } : path.position,
                scale: { x: pose.scale, y: pose.scale },
                style: { ...path.style, fillOpacity: pose.opacity,
                  strokeOpacity: path.metadata[marker]?.toString().endsWith("/base") ? pose.opacity : 0 },
              };
            });
            await local.updateItems(paths, drafts => {
              for (const [index, path] of drafts.entries()) {
                const next = nextPaths[index];
                if (path.position.x !== next.position.x || path.position.y !== next.position.y) path.position = next.position;
                if (path.scale.x !== next.scale.x) path.scale = next.scale;
                if (path.style.fillOpacity !== next.style.fillOpacity) path.style = next.style;
              }
            }, true);
            paths = nextPaths;
            if (!done && version === revision) {
              await new Promise<void>(resolve => { requestAnimationFrame(() => resolve()); });
            }
          }
          if (scene !== generation) return;
          if (interrupted) {
            // Discard only the incomplete transitions. The next pass uses the latest layout.
            for (const key of moving.keys()) {
              expired.push(...current.get(key)!.paths.map(path => path.id));
              current.delete(key);
            }
            await local.deleteItems(expired);
            continue;
          }
          for (const [key, { to }] of moving) {
            const item = current.get(key)!;
            if (to) {
              item.badge = wanted.get(key) ?? to;
              item.paths = paths.filter(path => path.attachedTo === to.token &&
                String(path.metadata[marker]).startsWith(key + "/"));
            } else {
              expired.push(...item.paths.map(p => p.id));
              current.delete(key);
            }
          }
          if (expired.length) await local.deleteItems(expired);
        }
      } finally {
        rendering = false;
      }
    }

    function refreshBadges() {
      const next = new Map(conditionLayout(latest, dpi).map(b => [b.token + "/" + b.id, b]));
      const changed = next.size !== wanted.size || [...next].some(([key, badge]) => !sameLayout(wanted.get(key), badge));
      for (const [key, badge] of next) {
        const item = current.get(key);
        if (item && sameLayout(item.badge, badge)) item.badge = badge;
      }
      wanted = next;
      if (!changed && !first) return;
      revision++;
      pending = true;
      void render().catch(console.error);
    }

    void Promise.all([
      OBR.scene.grid.getDpi(), local.getItems(item => item.metadata[marker] !== undefined),
    ]).then(async ([value, stale]) => {
      if (scene !== generation) return;
      if (stale.length) await local.deleteItems(stale.map(item => item.id));
      if (scene !== generation) return;
      dpi = value;
      refreshBadges();
    }).catch(console.error);

    function update(items: Item[]) {
      if (scene !== generation) return;
      initialized = true;
      latest = items;
      if (dpi) refreshBadges();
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
