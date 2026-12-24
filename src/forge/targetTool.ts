import OBR, { buildShape, Item, Player } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { forge } from "./trialRules";

const tool = getPluginId("target");
const mode = getPluginId("target-select");
const icons = [{ icon: "/target.svg", label: "Выбрать цель" }];
const marker = getPluginId("target-ring");

export async function selectedTarget(): Promise<string | undefined> {
  const id = (await OBR.player.getMetadata())[tool];
  if (typeof id !== "string" || !id) return;
  return id;
}

function trackMarkers() {
  let queue = Promise.resolve();
  async function redraw() {
    if (!await OBR.scene.isReady()) return;
    const [players, metadata, color, items, current] = await Promise.all([
      OBR.party.getPlayers(), OBR.player.getMetadata(), OBR.player.getColor(),
      OBR.scene.items.getItems(item => item.visible && item.layer === "CHARACTER"),
      OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
    ]);
    const owners = new Map<string, Pick<Player, "color" | "metadata">>(players.map(p => [p.id, p]));
    owners.set(OBR.player.id, { metadata, color });
    const wanted = new Map<string, { token: Item; color: string; index: number }>();
    const counts = new Map<string, number>();
    for (const [id, player] of [...owners].sort(([a], [b]) => a.localeCompare(b))) {
      const token = items.find(item => item.id === player.metadata[tool]);
      if (!token) continue;
      const index = counts.get(token.id) ?? 0;
      counts.set(token.id, index + 1);
      wanted.set(id, { token, color: player.color, index });
    }
    const remove: string[] = [];
    for (const ring of current) {
      const id = String(ring.metadata[marker]);
      const next = wanted.get(id);
      if (next && ring.attachedTo === next.token.id && ring.metadata.color === next.color && ring.metadata.index === next.index) {
        wanted.delete(id);
      } else remove.push(ring.id);
    }
    if (remove.length) await OBR.scene.local.deleteItems(remove);
    if (!wanted.size) return;
    const rings = await Promise.all([...wanted].map(async ([id, { token, color, index }]) => {
      const bounds = await OBR.scene.items.getItemBounds([token.id]);
      const size = Math.max(bounds.width, bounds.height);
      const width = Math.max(2, size * 0.035);
      const diameter = size + width * (2 + 3 * index);
      return buildShape().shapeType("CIRCLE").width(diameter).height(diameter)
        .position(bounds.center).attachedTo(token.id).layer("POINTER").disableHit(true).locked(true)
        .fillOpacity(0).strokeColor(color).strokeOpacity(1).strokeWidth(width)
        .metadata({ [marker]: id, color, index }).build();
    }));
    await OBR.scene.local.addItems(rings);
  }
  let pending = false;
  function refresh() {
    if (pending) return;
    pending = true;
    queue = queue.then(async () => { pending = false; await redraw(); }).catch(console.warn);
  }
  OBR.party.onChange(refresh);
  OBR.player.onChange(refresh);
  OBR.scene.items.onChange(refresh);
  OBR.scene.onReadyChange(ready => {
    if (!ready) void OBR.player.setMetadata({ [tool]: "" });
    else refresh();
  });
  refresh();
}

export async function registerTargetTool() {
  trackMarkers();
  let previous = await OBR.tool.getActiveTool();
  if (previous === tool) previous = "rodeo.owlbear.tool/move";
  let hover: Item | undefined;
  let lastToggle = 0;
  let toggling = false;
  OBR.tool.onToolChange(id => { if (id !== tool) previous = id; });
  async function toggle(target?: Item) {
    if (toggling || !target || target.layer !== "CHARACTER" || Date.now() - lastToggle < 120) return;
    lastToggle = Date.now();
    toggling = true;
    try {
      const selected = (await OBR.player.getMetadata())[tool];
      await OBR.player.setMetadata({ [tool]: selected === target.id ? "" : target.id });
    } finally { toggling = false; }
  }
  await OBR.tool.createMode({
    id: mode, icons,
    onToolMove: (_, event) => { hover = event.target; },
    onDeactivate: () => { hover = undefined; },
    onKeyDown: (_, event) => {
      if (event.repeat) return;
      if (event.key === "Escape") void OBR.tool.activateTool(previous);
      if (event.code === "KeyE") void toggle(hover);
    },
    onToolClick: async (_, { target }) => {
      await toggle(target);
      await OBR.tool.activateTool(previous);
    },
  });
  await OBR.tool.create({
    id: tool, defaultMode: mode, icons, shortcut: "E",
    onClick: context => {
      if (context.activeTool !== tool || !hover) return true;
      void toggle(hover);
      return false;
    },
  });
}
