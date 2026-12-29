import OBR, { buildImage, isImage, Item } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { conditionIcon } from "./conditionIcons";
import { Condition, conditionIds, conditionKey, heroHp, readConditions, syncHeroConditions } from "./conditions";

const marker = getPluginId("condition-icon");
const images = new Map<Condition, Promise<string>>();

function png(id: Condition) {
  let image = images.get(id);
  if (!image) {
    image = (async () => {
      const icon = new Image();
      icon.src = conditionIcon(id);
      await icon.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      canvas.getContext("2d")!.drawImage(icon, 0, 0);
      return canvas.toDataURL();
    })();
    images.set(id, image);
  }
  return image;
}

function placements(items: Item[], dpi: number) {
  const result = new Map<string, { id: Condition; token: string; x: number; y: number; size: number }>();
  for (const token of items) {
    if (!token.visible || token.layer !== "CHARACTER" || !token.metadata[conditionKey] ||
        !isImage(token) || token.grid.dpi <= 0) continue;
    const state = readConditions(token.metadata);
    const ids = conditionIds.filter(id => state[id]);
    if (!ids.length) continue;
    const sx = dpi * token.scale.x / token.grid.dpi;
    const sy = dpi * token.scale.y / token.grid.dpi;
    const width = Math.abs(token.image.width * sx);
    const height = Math.abs(token.image.height * sy);
    const unit = Math.min(width, height);
    const dx = (token.image.width / 2 - token.grid.offset.x) * sx;
    const dy = (token.image.height / 2 - token.grid.offset.y) * sy;
    const rotation = token.rotation * Math.PI / 180;
    const x = token.position.x + dx * Math.cos(rotation) - dy * Math.sin(rotation);
    const y = token.position.y + dx * Math.sin(rotation) + dy * Math.cos(rotation);
    const step = Math.min(0.45, 2.4 / Math.max(1, ids.length - 1));
    const size = unit * Math.min(.22, step * .49);
    ids.forEach((id, index) => {
      const angle = -Math.PI / 2 - 1.2 + step * index;
      const key = [token.id, id, index, step, sx, sy, rotation, dpi].join("/");
      result.set(key, {
        id, token: token.id, size,
        x: x + (width / 2 + size * .32) * Math.cos(angle),
        y: y + (height / 2 + size * .32) * Math.sin(angle),
      });
    });
  }
  return result;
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
        width: 236, height: 192, hidePaper: true,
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
    let previous = new Map<string, number>();
    let latest: Item[] | undefined;
    let pending = false;
    let current: Item[] = [];
    let dpi = 0;
    let queue = Promise.all([
      OBR.scene.grid.getDpi(), OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
    ]).then(([value, stale]) => { dpi = value; current = stale; }).catch(console.error);

    async function redraw() {
      pending = false;
      if (scene !== generation || !latest || !dpi) return;
      const wanted = placements(latest, dpi);
      const remove: string[] = [];
      for (const item of current) {
        if (!wanted.delete(String(item.metadata[marker]))) remove.push(item.id);
      }
      if (!remove.length && !wanted.size) return;
      const icons = await Promise.all([...wanted].map(async ([key, icon]) => {
        const url = await png(icon.id);
        const scale = icon.size / dpi;
        return buildImage({ url, mime: "image/png", width: 128, height: 128 },
          { dpi: 128, offset: { x: 64, y: 64 } })
          .position({ x: icon.x, y: icon.y }).scale({ x: scale, y: scale })
          .layer("POINTER").attachedTo(icon.token).disableAttachmentBehavior(["ROTATION", "COPY"])
          .locked(true).disableHit(true).metadata({ [marker]: key }).build();
      }));
      if (scene !== generation) return;
      if (remove.length) {
        await OBR.scene.local.deleteItems(remove);
        current = current.filter(item => !remove.includes(item.id));
      }
      if (icons.length && scene === generation) {
        await OBR.scene.local.addItems(icons);
        current.push(...icons);
      }
    }

    function update(items: Item[]) {
      if (scene !== generation) return;
      latest = items;
      const next = new Map<string, number>();
      const changes = new Map<string, number | undefined>();
      for (const token of items) {
        if (token.layer !== "CHARACTER") continue;
        const hp = heroHp(token.metadata);
        if (hp === undefined) continue;
        next.set(token.id, hp);
        const before = previous.get(token.id);
        if ((hp === 0 && before !== undefined && before > 0) ||
            (hp > 0 && readConditions(token.metadata).unconscious?.includes("zero-hp"))) {
          changes.set(token.id, before);
        }
      }
      previous = next;
      if (gm && changes.size) {
        queue = queue.then(async () => {
          if (scene !== generation || !gm) return;
          await OBR.scene.items.updateItems([...changes.keys()], tokens => {
            for (const token of tokens) syncHeroConditions(token.metadata, changes.get(token.id));
          });
        }).catch(console.error);
      }
      if (pending) return;
      pending = true;
      queue = queue.then(redraw).catch(console.error);
    }

    stop = OBR.scene.items.onChange(update);
    void OBR.scene.items.getItems().then(items => { if (!latest) update(items); }).catch(console.error);
  }
  OBR.scene.onReadyChange(reset);
  const ready = await OBR.scene.isReady();
  if (!generation) reset(ready);
}
