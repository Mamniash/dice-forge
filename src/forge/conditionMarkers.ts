import OBR, { buildPath, Command, Item, PathCommand } from "@owlbear-rodeo/sdk";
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
        width: 344, height: 492, hidePaper: true,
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
    let current: Item[] = [];
    let latest: Item[] = [];
    let dpi = 0;
    let pending = false;
    let queue = Promise.all([
      OBR.scene.grid.getDpi(), OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
    ]).then(([value, stale]) => { dpi = value; current = stale; }).catch(console.error);

    async function redraw() {
      pending = false;
      if (scene !== generation || !dpi) return;
      const wanted = new Map<string, Badge>();
      for (const badge of conditionLayout(latest, dpi)) {
        // The attachment follows position changes, including in-progress drags.
        const key = [badge.token, badge.id, badge.angle, badge.size, badge.radiusX, badge.radiusY].join("/");
        wanted.set(key, badge);
      }
      const existing = new Map(current.map(item => [String(item.metadata[marker]), item]));
      const add: Item[] = [];
      const keep = new Set<string>();
      for (const [key, badge] of wanted) {
        const base = existing.get(key + "/base");
        const symbol = existing.get(key + "/symbol");
        const detail = existing.get(key + "/detail");
        if (base && symbol && detail) {
          keep.add(base.id);
          keep.add(symbol.id);
          keep.add(detail.id);
        } else add.push(...buildBadge(badge, key));
      }
      const remove = current.filter(item => !keep.has(item.id));
      if (remove.length) {
        await OBR.scene.local.deleteItems(remove.map(item => item.id));
        current = current.filter(item => keep.has(item.id));
      }
      if (scene === generation && add.length) {
        await OBR.scene.local.addItems(add);
        current.push(...add);
      }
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
