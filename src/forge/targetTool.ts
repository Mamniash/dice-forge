import OBR, { buildPath, Command, isImage, Item, PathCommand, Player } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { badgeAt, conditionLayout, visibleBadges } from "./conditionLayout";
import { createConditionHover } from "./conditionHover";
import { conditionClicks } from "./conditionClicks";
import { removeCondition } from "./conditions";
import { blockedTool } from "./pause";
import { targetSelection } from "./targetSelection";

const tool = getPluginId("target");
const mode = getPluginId("target-select");
const marker = getPluginId("target-ring");

export async function selectedTarget(): Promise<string | undefined> {
  const id = (await OBR.player.getMetadata())[tool];
  if (typeof id !== "string" || !id) return;
  return id;
}

function corners(width: number, height: number, index: number): PathCommand[] {
  const size = Math.min(width, height);
  const gap = size * (0.022 + 0.14 * index);
  const length = size * 0.112;
  const halfBase = size * 0.046;
  const commands: PathCommand[] = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      const dx = x * Math.SQRT1_2;
      const dy = y * Math.SQRT1_2;
      const tipX = dx * (width / 2 + gap);
      const tipY = dy * (height / 2 + gap);
      const baseX = tipX + dx * length;
      const baseY = tipY + dy * length;
      commands.push(
        [Command.MOVE, tipX, tipY],
        [Command.LINE, baseX - dy * halfBase, baseY + dx * halfBase],
        [Command.LINE, baseX + dy * halfBase, baseY - dx * halfBase],
        [Command.CLOSE],
      );
    }
  }
  return commands;
}

async function trackMarkers() {
  let queue = Promise.resolve();
  let writes = Promise.resolve();
  let writing = 0;
  let [players, metadata, color, items, current, dpi] = await Promise.all([
    OBR.party.getPlayers(), OBR.player.getMetadata(), OBR.player.getColor(),
    OBR.scene.items.getItems(), OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
    OBR.scene.grid.getDpi(),
  ]);
  const tooltip = createConditionHover();
  let badges = conditionLayout(items, dpi);
  let ready = true;
  let gm = await OBR.player.getRole() === "GM";
  async function redraw() {
    if (!ready) return;
    const owners = new Map<string, Pick<Player, "color" | "metadata">>(players.map(p => [p.id, p]));
    owners.set(OBR.player.id, { metadata, color });
    const wanted = new Map<string, { token: Item; color: string; index: number }>();
    const counts = new Map<string, number>();
    for (const [id, player] of [...owners].sort(([a], [b]) => a.localeCompare(b))) {
      const token = items.find(item => item.visible && item.layer === "CHARACTER" && item.id === player.metadata[tool]);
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
    if (!remove.length && !wanted.size) return;
    const markers = await Promise.all([...wanted].map(async ([id, { token, color, index }]) => {
      // Image bounds can include the nameplate. Use the artwork size for the marker.
      const image = isImage(token) && token.grid.dpi > 0 ? token : undefined;
      const bounds = image ? undefined : await OBR.scene.items.getItemBounds([token.id]);
      const scale = image ? dpi / image.grid.dpi : 1;
      const width = image ? image.image.width * scale * Math.abs(image.scale.x) : bounds!.width;
      const height = image ? image.image.height * scale * Math.abs(image.scale.y) : bounds!.height;
      const center = image ? {
        x: image.position.x + (image.image.width / 2 - image.grid.offset.x) * scale * image.scale.x,
        y: image.position.y + (image.image.height / 2 - image.grid.offset.y) * scale * image.scale.y,
      } : bounds!.center;
      return buildPath().commands(corners(width, height, index))
        .position(center).attachedTo(token.id).layer("POINTER").disableHit(true).locked(true)
        .fillColor(color).fillOpacity(1).strokeColor("#10131e").strokeOpacity(0.85)
        .strokeWidth(Math.max(0.8, Math.min(width, height) * 0.009))
        .metadata({ [marker]: id, color, index }).build();
    }));
    if (!ready) return;
    await Promise.all([
      remove.length && OBR.scene.local.deleteItems(remove),
      markers.length && OBR.scene.local.addItems(markers),
    ]);
    current = [...current.filter(item => !remove.includes(item.id)), ...markers];
  }
  let pending = false;
  function refresh() {
    if (pending) return;
    pending = true;
    queue = queue.then(async () => { pending = false; await redraw(); }).catch(console.warn);
  }
  OBR.party.onChange(next => { players = next; refresh(); });
  OBR.player.onChange(player => {
    gm = player.role === "GM";
    color = player.color;
    if (!writing) metadata = player.metadata;
    refresh();
  });
  OBR.scene.items.onChange(next => {
    items = next;
    badges = conditionLayout(items, dpi);
    tooltip.refresh(visibleBadges(badges));
    refresh();
  });
  OBR.scene.onReadyChange(async active => {
    ready = false;
    tooltip.clear();
    if (!active) {
      metadata = { ...metadata, [tool]: "" };
      void OBR.player.setMetadata({ [tool]: "" });
      return;
    }
    [items, current, dpi] = await Promise.all([
      OBR.scene.items.getItems(), OBR.scene.local.getItems(item => item.metadata[marker] !== undefined),
      OBR.scene.grid.getDpi(),
    ]);
    badges = conditionLayout(items, dpi);
    ready = true;
    refresh();
  });
  refresh();
  const lockedUntil = new Map<string, number>();
  function hitBadge(point: { x: number; y: number }) {
    return badgeAt(visibleBadges(badges), point);
  }

  function removeBadge(badge: NonNullable<ReturnType<typeof hitBadge>>) {
    if (!gm || !ready) return;
    if ((lockedUntil.get(badge.token) ?? 0) > performance.now()) return;
    tooltip.clear();
    lockedUntil.set(badge.token, performance.now() + 220);
    void OBR.scene.items.updateItems([badge.token], ([token]) => {
      if (token) removeCondition(token.metadata, badge.id);
    }).catch(console.warn);
  }
  const clicks = conditionClicks(removeBadge);
  const interactiveBadge = (point: { x: number; y: number }) => gm && ready ? hitBadge(point) : undefined;
  function removableBadge(point: { x: number; y: number }) {
    const badge = interactiveBadge(point);
    if (badge && (lockedUntil.get(badge.token) ?? 0) <= performance.now()) return badge;
  }
  function toggle(target?: Item) {
    const id = target?.layer === "CHARACTER" ? target.id : "";
    const next = id === metadata[tool] ? "" : id;
    if (next === (metadata[tool] ?? "")) return;
    // Show the local change immediately. Serialise only the shared writes so
    // a second press can cancel the first before the server replies.
    metadata = { ...metadata, [tool]: next };
    refresh();
    writing++;
    writes = writes.then(() => OBR.player.setMetadata({ [tool]: next })).catch(async error => {
      console.warn(error);
      if (writing === 1) {
        metadata = await OBR.player.getMetadata();
        refresh();
      }
    }).finally(() => { writing--; });
  }
  return {
    toggle, clicks, interactiveBadge, removableBadge, selection: targetSelection(() => items),
    hoverBadge: (point: { x: number; y: number }) => tooltip.update(ready ? hitBadge(point) : undefined),
    clearBadge: tooltip.clear,
  };
}

export async function registerTargetTool() {
  if (!await OBR.scene.isReady()) {
    await new Promise<void>(resolve => {
      const stop = OBR.scene.onReadyChange(ready => {
        if (ready) {
          stop();
          resolve();
        }
      });
    });
  }
  const { toggle, clicks, interactiveBadge, removableBadge, hoverBadge, clearBadge, selection } = await trackMarkers();
  const icons = [{ icon: "/target.svg", label: "Выбрать цель" }];
  let hover: Item | undefined;
  let hasPointer = false;
  let firstPressUntil = 0;

  function resetPointer() {
    selection.clear();
    clicks.reset();
    clearBadge();
    hover = undefined;
    hasPointer = false;
    firstPressUntil = 0;
  }

  await OBR.tool.createMode({
    id: mode,
    icons: [{ ...icons[0], filter: { activeTools: [tool] } }],
    cursors: [
      { cursor: "grabbing", filter: { dragging: true } },
      { cursor: "pointer", filter: { target: [{ key: "locked", value: false }] } },
      { cursor: "move" },
    ],
    preventDrag: {},
    onToolClick: (_, event) => !interactiveBadge(event.pointerPosition) && !selection.click(event),
    onToolDoubleClick: (_, event) => !event.shiftKey && !interactiveBadge(event.pointerPosition),
    onToolMove: (_, event) => {
      hoverBadge(event.pointerPosition);
      hover = event.target;
      hasPointer = true;
      // Activation has no pointer coordinates. Use only a fresh token hit,
      // never a stale target or a later movement across the map.
      if (performance.now() < firstPressUntil && hover?.layer === "CHARACTER") toggle(hover);
      firstPressUntil = 0;
    },
    onToolDown: (_, event) => {
      if (!interactiveBadge(event.pointerPosition)) selection.down(event);
      clicks.down(removableBadge(event.pointerPosition));
      clearBadge();
      firstPressUntil = 0;
      hover = event.target;
      hasPointer = true;
    },
    onToolUp: (_, event) => {
      clicks.up(removableBadge(event.pointerPosition), performance.now());
      hover = event.target;
    },
    onToolDragStart: (_, event) => {
      clicks.reset();
      selection.start(event);
    },
    onToolDragMove: (_, event) => {
      clearBadge();
      selection.move(event);
    },
    onToolDragEnd: (_, event) => {
      selection.end(event);
      hover = event.target;
    },
    onToolDragCancel: resetPointer,
    onDeactivate: resetPointer,
    onKeyDown: (_, event) => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.code !== "KeyE" && event.key?.toLowerCase() !== "e") return;
      if (hasPointer) toggle(hover);
      else firstPressUntil = performance.now() + 350;
    },
  });
  OBR.scene.onReadyChange(() => {
    selection.reset();
    resetPointer();
  });

  await OBR.tool.create({
    id: tool,
    icons,
    defaultMode: mode,
    shortcut: "E",
    onClick: context => {
      if (context.activeTool === tool) return false;
      resetPointer();
      firstPressUntil = performance.now() + 350;
      return true;
    },
  });

  // Start in targeting once per room, leaving subsequent tool choices to the player.
  if (await OBR.tool.getActiveTool() !== blockedTool) await OBR.tool.activateTool(tool);
}
