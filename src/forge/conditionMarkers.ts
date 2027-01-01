import OBR, { type Path, buildPath, Command, Item, PathCommand } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { readConditions, syncHeroConditions, undoKey } from "./conditions";
import { forge, stat } from "./trialRules";
import { Badge, badgeKey, conditionLayout, displayedBadges } from "./conditionLayout";
import { badgePose, samePosition, type Pose } from "./conditionMotion";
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
    displayedBadges.clear();
    if (!ready) return;
    let previous = new Map<string, { hp: number; undo: unknown }>();
    let initialized = false;
    type Marker = {
      paths: Path[];
      pose: Pose;
      start: Pose;
      target?: Badge;
      started: number;
    };
    const current = new Map<string, Marker>();
    let latest: Item[] = [];
    let dpi = 0;
    let first = true;
    let updating = false;
    let dirty = false;
    let frame = 0;
    const local = OBR.scene.local;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let queue = Promise.resolve();

    function schedule() {
      if (frame || !dpi || scene !== generation) return;
      frame = window.setTimeout(() => {
        frame = 0;
        draw();
      }, 20);
    }

    function draw() {
      if (scene !== generation) return;
      let moving = false;
      try {
        const now = performance.now();
        const instant = first || reduced.matches;
        const add: Path[] = [];
        const remove: string[] = [];
        if (dirty) {
          dirty = false;
          const wanted = new Map(conditionLayout(latest, dpi).map(b => [badgeKey(b), b]));
          const visible = new Set(latest.filter(t => t.visible !== false).map(t => t.id));
          for (const [key, item] of current) {
            const target = wanted.get(key);
            const replaced = !target && item.pose.badge.id.startsWith("exhaustion") &&
              [...wanted.values()].some(b => b.token === item.pose.badge.token && b.id.startsWith("exhaustion"));
            if (!target && (!visible.has(item.pose.badge.token) || replaced)) {
              remove.push(...item.paths.map(p => p.id));
              current.delete(key);
              displayedBadges.delete(key);
              continue;
            }
            if (target && item.target && samePosition(target, item.target)) {
              item.target = target;
              continue;
            }
            if (!target && !item.target) continue;
            item.start = item.pose;
            item.target = target;
            item.started = now;
            if (!target) displayedBadges.delete(key);
          }
          for (const [key, badge] of wanted) {
            if (current.has(key)) continue;
            const paths = buildBadge(badge, key);
            const pose = { badge, opacity: instant ? 1 : badge.id.startsWith("exhaustion") ? 0.35 : 0.18 };
            if (!instant) {
              for (const path of paths) {
                path.style.fillOpacity = pose.opacity;
                if (path.style.strokeOpacity) path.style.strokeOpacity = pose.opacity;
                const scale = badge.size / 32 * (.8 + .2 * pose.opacity);
                path.scale = { x: scale, y: scale };
              }
            }
            current.set(key, { paths, pose, start: pose, target: badge, started: now });
            add.push(...paths);
          }
          first = false;
        }
        if (remove.length) void local.deleteItems(remove).catch(console.error);
        if (add.length) void local.addItems(add).catch(console.error);
        if (add.length) {
          for (const [key, item] of current) {
            if (item.target && item.pose.opacity) displayedBadges.set(key, item.pose.badge);
          }
        }

        const changes: { key: string; item: Marker; pose: Pose; paths: Path[] }[] = [];
        const expired: string[] = [];
        for (const [key, item] of current) {
          const { start, target, started } = item;
          const elapsed = instant ? 150 : performance.now() - started;
          const pose = badgePose(start, target, elapsed);
          if (!target && !pose.opacity) {
            expired.push(...item.paths.map(p => p.id));
            current.delete(key);
            continue;
          }
          if (elapsed < 150) {
            moving = true;
            if (updating) continue;
          }
          const shift = !samePosition(item.pose.badge, pose.badge);
          if (!shift && pose.opacity === item.pose.opacity) {
            if (target && pose.opacity) displayedBadges.set(key, pose.badge);
            continue;
          }
          const scale = pose.badge.size / 32 * (.8 + .2 * pose.opacity);
          const paths = item.paths.map((path, index) => ({
            ...path,
            position: shift ? { x: pose.badge.x, y: pose.badge.y } : path.position,
            scale: { x: scale, y: scale },
            style: { ...path.style, fillOpacity: pose.opacity, strokeOpacity: index === 0 ? pose.opacity : 0 },
          }));
          changes.push({ key, item, pose, paths });
        }
        if (changes.length) {
          const before = changes.flatMap(c => c.item.paths);
          const after = changes.flatMap(c => c.paths);
          const settling = updating;
          if (!settling) updating = true;
          void local.updateItems(before, drafts => {
            drafts.forEach((path, index) => {
              const next = after[index];
              if (next.position !== before[index].position) path.position = next.position;
              if (next.scale.x !== path.scale.x) path.scale = next.scale;
              if (next.style.fillOpacity !== path.style.fillOpacity) path.style = next.style;
            });
          }, !settling && moving).catch(console.error).finally(() => {
            if (!settling) updating = false;
          });
          for (const { key, item, pose, paths } of changes) {
            item.pose = pose;
            item.paths = paths;
            if (item.target && pose.opacity) displayedBadges.set(key, pose.badge);
          }
        }
        if (expired.length) void local.deleteItems(expired).catch(console.error);
      } finally {
        if (dirty || moving) schedule();
      }
    }

    void Promise.all([
      OBR.scene.grid.getDpi(), local.getItems(item => item.metadata[marker] !== undefined),
    ]).then(async ([value, stale]) => {
      if (scene !== generation) return;
      if (stale.length) await local.deleteItems(stale.map(item => item.id));
      dpi = value;
      schedule();
    }).catch(console.error);

    function update(items: Item[]) {
      if (scene !== generation) return;
      initialized = true;
      latest = items;
      dirty = true;
      schedule();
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
