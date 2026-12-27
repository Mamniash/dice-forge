import OBR, { type Metadata } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import "./pause.css";

const pauseKey = getPluginId("paused");
const modalId = getPluginId("pause-screen");
export const blockedTool = getPluginId("paused-tool");
const blockedMode = getPluginId("paused-mode");
const pauseChannel = getPluginId("pause-request");
const hiddenIcons = [{ icon: "/pause.svg", label: "Пауза", filter: { roles: ["GM" as const] } }];

export function listenForPauseKey() {
  function keydown(event: KeyboardEvent) {
    if (event.code !== "Space" || event.repeat || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select"))) return;
    event.preventDefault();
    event.stopPropagation();
    void OBR.broadcast.sendMessage(pauseChannel, null, { destination: "LOCAL" }).catch(console.warn);
  }
  window.addEventListener("keydown", keydown, true);
  return () => window.removeEventListener("keydown", keydown, true);
}

export function watchPause(change: (paused: boolean, gm: boolean) => void) {
  let disposed = false;
  let paused: boolean | undefined;
  let gm: boolean | undefined;
  let last: string | undefined;
  function notify() {
    if (disposed || paused === undefined || gm === undefined) return;
    const state = `${paused}:${gm}`;
    if (last === state) return;
    last = state;
    change(paused, gm);
  }
  function update(metadata: Metadata) {
    paused = metadata[pauseKey] === true;
    notify();
  }
  const offRoom = OBR.room.onMetadataChange(update);
  const offPlayer = OBR.player.onChange(player => {
    gm = player.role === "GM";
    notify();
  });
  void OBR.room.getMetadata().then(metadata => {
    if (paused === undefined) update(metadata);
  }).catch(console.warn);
  void OBR.player.getRole().then(role => {
    if (gm === undefined) gm = role === "GM";
    notify();
  }).catch(console.warn);
  return () => { disposed = true; offRoom(); offPlayer(); };
}

export function showPlayerPause() {
  document.body.classList.add("df-paused");
  const screen = document.createElement("div");
  screen.className = "df-pause";
  screen.setAttribute("role", "status");
  const label = document.createElement("span");
  label.className = "df-pause-label";
  label.textContent = "Игра на паузе";
  screen.append(label);
  document.body.append(screen);
  window.addEventListener("keydown", event => {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  watchPause((paused, gm) => {
    if (!paused || gm) void OBR.modal.close(modalId).catch(console.warn);
  });
}

let toggleRequest: (() => Promise<void>) | undefined;

export function requestPause() {
  void toggleRequest?.().catch(console.warn);
}

export function registerPause() {
  let blocked = false;
  let previousTool: string | undefined;
  let toolReady = false;
  let previousMode: string | undefined;
  let queue = Promise.resolve();
  let switching = false;
  let lastToggle = -Infinity;

  async function toggle() {
    if (switching || performance.now() - lastToggle < 180) return;
    switching = true;
    lastToggle = performance.now();
    try {
      if (await OBR.player.getRole() !== "GM") return;
      const metadata = await OBR.room.getMetadata();
      await OBR.room.setMetadata({ [pauseKey]: metadata[pauseKey] !== true });
    } finally {
      switching = false;
    }
  }

  toggleRequest = toggle;
  OBR.broadcast.onMessage(pauseChannel, ({ connectionId }) => {
    void OBR.player.getConnectionId().then(own => {
      if (own === connectionId) requestPause();
    }).catch(console.warn);
  });

  async function blockPlayer() {
    void OBR.modal.open({
      id: modalId, url: "/background.html?view=pause", fullScreen: true,
      hideBackdrop: true, hidePaper: true, disablePointerEvents: false,
    }).catch(console.warn);
    await blockScene();
  }

  async function blockScene() {
    if (!blocked || !await OBR.scene.isReady()) return;
    if (toolReady) {
      await OBR.tool.activateTool(blockedTool);
      await OBR.player.deselect();
      return;
    }
    [previousTool, previousMode] = await Promise.all([OBR.tool.getActiveTool(), OBR.tool.getActiveToolMode()]);
    await OBR.tool.createMode({
      id: blockedMode, icons: hiddenIcons,
      preventDrag: {}, onToolClick: () => false, onToolDoubleClick: () => false,
    });
    await OBR.tool.create({ id: blockedTool, icons: hiddenIcons, defaultMode: blockedMode });
    toolReady = true;
    // Changing the active mode cancels an in-progress drag on this client.
    await OBR.tool.activateTool(blockedTool);
    await OBR.player.deselect();
  }

  async function releasePlayer() {
    void OBR.modal.close(modalId).catch(console.warn);
    try {
      if (previousTool && await OBR.scene.isReady() && await OBR.tool.getActiveTool() === blockedTool) {
        await OBR.tool.activateTool(previousTool);
        if (previousMode) await OBR.tool.activateMode(previousTool, previousMode);
      }
    } finally {
      toolReady = false;
      previousTool = previousMode = undefined;
      await Promise.allSettled([OBR.tool.remove(blockedTool), OBR.tool.removeMode(blockedMode)]);
    }
  }

  OBR.scene.onReadyChange(ready => {
    if (ready && blocked) queue = queue.then(blockScene).catch(console.warn);
  });
  OBR.tool.onToolChange(id => {
    if (blocked && toolReady && id !== blockedTool) {
      void OBR.tool.activateTool(blockedTool).catch(console.warn);
    }
  });
  OBR.player.onChange(player => {
    if (blocked && player.role === "PLAYER" && player.selection?.length) {
      void OBR.player.deselect().catch(console.warn);
    }
  });
  watchPause((paused, gm) => {
    const next = paused && !gm;
    if (next === blocked) return;
    blocked = next;
    queue = queue.then(next ? blockPlayer : releasePlayer).catch(console.warn);
  });
}
