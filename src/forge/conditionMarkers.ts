import OBR, { Item } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { heroHp, readConditions, syncHeroConditions } from "./conditions";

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
    let initialized = false;
    let queue = Promise.resolve();

    function update(items: Item[]) {
      if (scene !== generation) return;
      initialized = true;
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
    }

    stop = OBR.scene.items.onChange(update);
    void OBR.scene.items.getItems().then(items => { if (!initialized) update(items); }).catch(console.error);
  }
  OBR.scene.onReadyChange(reset);
  const ready = await OBR.scene.isReady();
  if (!generation) reset(ready);
}
