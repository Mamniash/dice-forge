import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "./plugin/getPluginId";

OBR.onReady(async () => {
  OBR.modal.open({
    id: getPluginId("overlay"),
    url: "/popover.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
  // The scrollable history stops at the left edge of the native scene control.
  // The independent dock stays aligned with its right edge.
  await OBR.popover.open({
    id: getPluginId("results"),
    url: "/results.html",
    width: 378,
    height: 1,
    anchorElementId: "grid-button",
    anchorOrigin: { horizontal: "LEFT", vertical: "TOP" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    marginThreshold: 12,
  });
  await OBR.popover.open({
    id: getPluginId("history-dock"),
    url: "/results.html?view=dock",
    width: 76,
    height: 48,
    anchorElementId: "grid-button",
    anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    marginThreshold: 12,
  });
});
