import { registerTargetTool } from "./forge/targetTool";
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "./plugin/getPluginId";

OBR.onReady(async () => {
  void registerTargetTool().catch(console.error);
  OBR.modal.open({
    id: getPluginId("overlay"),
    url: "/popover.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
  // The history keeps one anchored frame for both sizes.
  await OBR.popover.open({
    id: getPluginId("history-dock"),
    url: "/results.html",
    width: 116,
    height: 48,
    anchorElementId: "grid-button",
    anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    marginThreshold: 12,
  });
});
