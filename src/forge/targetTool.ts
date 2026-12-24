import OBR, { buildPath, Command, Item, PathCommand, Player } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";

const tool = getPluginId("target");
const mode = getPluginId("target-select");
const icons = [{ icon: "/target.svg", label: "Выбрать цель" }];
const marker = getPluginId("target-ring");

export async function selectedTarget(): Promise<string | undefined> {
  const id = (await OBR.player.getMetadata())[tool];
  if (typeof id !== "string" || !id) return;
  return id;
}

function corners(width: number, height: number, index: number): PathCommand[] {
  const size = Math.min(width, height);
  const gap = size * (0.045 + 0.085 * index);
  const arm = size * 0.15;
  const commands: PathCommand[] = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      const left = x * (width / 2 + gap);
      const top = y * (height / 2 + gap);
      // The tip is outside the token, with the two wings pointing away from it.
      commands.push(
        [Command.MOVE, left + x * arm, top - y * arm * 0.2],
        [Command.LINE, left, top],
        [Command.LINE, left - x * arm * 0.2, top + y * arm],
      );
    }
  }
  return commands;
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
    const markers = await Promise.all([...wanted].map(async ([id, { token, color, index }]) => {
      const bounds = await OBR.scene.items.getItemBounds([token.id]);
      const size = Math.min(bounds.width, bounds.height);
      return buildPath().commands(corners(bounds.width, bounds.height, index))
        .position(bounds.center).attachedTo(token.id).layer("POINTER").disableHit(true).locked(true)
        .fillOpacity(0).strokeColor(color).strokeOpacity(1).strokeWidth(Math.max(2, size * 0.036))
        .metadata({ [marker]: id, color, index }).build();
    }));
    await OBR.scene.local.addItems(markers);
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
  let hover: Item | undefined;
  let hasPointer = false;
  let armedUntil = 0;
  let lastToggle = -Infinity;
  let queue = Promise.resolve();

  function toggle() {
    const now = performance.now();
    if (now - lastToggle < 100) return;
    if (!hasPointer) {
      armedUntil = now + 350;
      return;
    }
    armedUntil = 0;
    lastToggle = now;
    const id = hover?.layer === "CHARACTER" ? hover.id : "";
    queue = queue.then(async () => {
      const current = await selectedTarget();
      const next = id === current ? "" : id;
      if (next !== (current ?? "")) await OBR.player.setMetadata({ [tool]: next });
    }).catch(console.warn);
  }

  await OBR.tool.createMode({
    id: mode,
    icons: [{ ...icons[0], filter: { activeTools: [tool] } }],
    onToolMove: (_, event) => {
      hover = event.target;
      hasPointer = true;
      if (performance.now() < armedUntil) toggle();
      armedUntil = 0;
    },
    onDeactivate: () => {
      hover = undefined;
      hasPointer = false;
      armedUntil = 0;
    },
    onKeyDown: (_, event) => {
      if (!event.repeat && event.code === "KeyE" && !event.altKey && !event.ctrlKey && !event.metaKey) toggle();
    },
  });
  await OBR.tool.create({
    id: tool, defaultMode: mode, icons, shortcut: "E",
    onClick: context => {
      if (context.activeTool !== tool) {
        armedUntil = performance.now() + 350;
        return true;
      }
      toggle();
      return false;
    },
  });
}
