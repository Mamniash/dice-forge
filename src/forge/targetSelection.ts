import OBR, { buildPath, Command, isPath, type Item, type Path, type PathCommand, type ToolEvent, type Vector2 } from "@owlbear-rodeo/sdk";

function selectable(item?: Item): item is Item {
  return !!item && item.layer === "CHARACTER" && item.visible && !item.locked;
}

function rectangle(a: Vector2, b: Vector2): PathCommand[] {
  return [
    [Command.MOVE, a.x, a.y], [Command.LINE, b.x, a.y],
    [Command.LINE, b.x, b.y], [Command.LINE, a.x, b.y], [Command.CLOSE],
  ];
}

export function targetSelection(items: () => Item[]) {
  let pending = Promise.resolve();
  let origin: Vector2 | undefined;
  let frame: Path | undefined;
  let nextCommands: PathCommand[] | undefined;
  let revision = 0;
  let drawing = Promise.resolve();

  function enqueue(action: () => Promise<void>) {
    const scene = revision;
    pending = pending.then(async () => {
      if (scene === revision) await action();
    }).catch(console.warn);
  }

  function clear() {
    origin = undefined;
    nextCommands = undefined;
    const id = frame?.id;
    frame = undefined;
    if (id) drawing = drawing.then(() => OBR.scene.local.deleteItems([id])).catch(console.warn);
  }

  return {
    clear,
    reset() {
      revision++;
      clear();
    },
    click(event: ToolEvent) {
      if (!event.shiftKey || !selectable(event.target)) return false;
      const id = event.target.id;
      enqueue(async () => {
        const scene = revision;
        const selected = await OBR.player.getSelection();
        if (scene !== revision) return;
        if (selected?.includes(id)) await OBR.player.deselect([id]);
        else await OBR.player.select([id], false);
      });
      return true;
    },
    down(event: ToolEvent) {
      clear();
      if (event.shiftKey && !event.transformer && (!event.target || event.target.layer === "MAP")) {
        origin = event.pointerPosition;
      }
    },
    start(event: ToolEvent) {
      if (!origin) return;
      const path = buildPath().commands(rectangle(origin, event.pointerPosition))
        .position({ x: 0, y: 0 }).layer("POINTER").disableHit(true).locked(true)
        .fillColor("#b797ff").fillOpacity(0.14).strokeColor("#b797ff").strokeWidth(2).build();
      frame = path;
      drawing = drawing.then(() => OBR.scene.local.addItems([path])).catch(console.warn);
    },
    move(event: ToolEvent) {
      if (!origin || !frame) return;
      const path = frame;
      const queued = !!nextCommands;
      nextCommands = rectangle(origin, event.pointerPosition);
      if (queued) return;
      drawing = drawing.then(async () => {
        if (frame !== path || !nextCommands) return;
        const commands = nextCommands;
        nextCommands = undefined;
        await OBR.scene.local.updateItems([path.id], ([item]) => {
          if (item && isPath(item)) item.commands = commands;
        });
      }).catch(console.warn);
    },
    end(event: ToolEvent) {
      const a = origin;
      clear();
      if (!a) return;
      const b = event.pointerPosition;
      const ids = items().filter(selectable).filter(({ position: p }) =>
        p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) &&
        p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)
      ).map(item => item.id);
      if (ids.length) enqueue(() => OBR.player.select(ids, false));
    },
  };
}
