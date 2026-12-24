import { registerTargetTool } from "./forge/targetTool";
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "./plugin/getPluginId";

OBR.onReady(async () => {
  if (await OBR.player.getRole() === "GM") void registerTargetTool().catch(console.error);
  OBR.modal.open({
    id: getPluginId("overlay"),
    url: "/popover.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
  // The dock opens the feed only when it is visible.
  await OBR.popover.open({
    id: getPluginId("history-dock"),
    url: "/results.html?view=dock",
    width: 160,
    height: 48,
    anchorElementId: "grid-button",
    anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    marginThreshold: 12,
  });
});
