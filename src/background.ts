import manifest from "../public/manifest.json";
import { registerPause, showPlayerPause } from "./forge/pause";
import { clearLegacyHealthNumbers } from "./forge/healthNumbers";
import { registerTargetTool } from "./forge/targetTool";
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "./plugin/getPluginId";

OBR.onReady(async () => {
  if (new URLSearchParams(location.search).get("view") === "conditions") {
    const { showConditions } = await import("./forge/conditionPanel");
    await showConditions();
    return;
  }
  if (new URLSearchParams(location.search).get("view") === "pause-button") {
    const { registerPauseButton } = await import("./forge/pauseButton");
    registerPauseButton();
    return;
  }
  if (new URLSearchParams(location.search).get("view") === "pause") {
    showPlayerPause();
    return;
  }
  registerPause();
  void import("./forge/conditionMarkers").then(({ registerConditions }) => registerConditions()).catch(console.error);
  clearLegacyHealthNumbers();
  void registerTargetTool().catch(console.error);
  OBR.modal.open({
    id: getPluginId("overlay"),
    url: `/popover.html?v=${manifest.version}`,
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
  // Open the feed first so the fixed toggle stays above its bottom-right corner.
  const historyAnchor = {
    width: 116,
    height: 48,
    anchorElementId: "grid-button",
    anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    marginThreshold: 12,
  } as const;
  await OBR.popover.open({
    ...historyAnchor,
    id: getPluginId("history-feed"),
    url: "/results.html",
  });
  await OBR.popover.open({
    ...historyAnchor,
    id: getPluginId("history-dock"),
    url: "/results.html?view=dock",
  });
});
