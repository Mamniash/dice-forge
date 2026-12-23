import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "./plugin/getPluginId";

OBR.onReady(() => {
  OBR.modal.open({
    id: getPluginId("overlay"),
    url: "/popover.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
  OBR.popover.open({
    id: getPluginId("results"),
    url: "/results.html",
    width: 172,
    height: 45,
    anchorOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    disableClickAway: true,
    hidePaper: true,
    // Keep the entire feed clear of Owlbear's right tool rail and bottom controls.
    marginThreshold: 82,
  });
});
