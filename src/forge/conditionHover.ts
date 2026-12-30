import OBR, { buildLabel } from "@owlbear-rodeo/sdk";
import { Badge } from "./conditionLayout";
import { conditions } from "./conditions";

export function createConditionHover() {
  let hovered: Badge | undefined;
  let timer: number | undefined;
  let labelId: string | undefined;
  let queue = Promise.resolve();

  function clear() {
    hovered = undefined;
    window.clearTimeout(timer);
    const id = labelId;
    labelId = undefined;
    if (id) queue = queue.then(() => OBR.scene.local.deleteItems([id])).catch(console.warn);
  }

  function show(badge: Badge) {
    if (hovered !== badge) return;
    const label = buildLabel()
      .plainText(conditions[badge.id]).fontSize(13).fontWeight(600)
      .padding(5).lineHeight(1.2).cornerRadius(7).backgroundColor("#202435")
      .pointerDirection("DOWN").pointerHeight(4).pointerWidth(7)
      .minViewScale(1).maxViewScale(1)
      .position({ x: badge.x, y: badge.y - badge.size / 2 })
      .layer("POINTER").disableAutoZIndex(true).zIndex(13).locked(true).disableHit(true)
      .attachedTo(badge.token).disableAttachmentBehavior(["ROTATION", "COPY"]).build();
    labelId = label.id;
    queue = queue.then(() => OBR.scene.local.addItems([label])).catch(console.warn);
  }

  function update(badge?: Badge) {
    if (badge && hovered && badge.token === hovered.token && badge.id === hovered.id &&
        badge.x === hovered.x && badge.y === hovered.y && badge.size === hovered.size) return;
    clear();
    if (!badge) return;
    hovered = badge;
    timer = window.setTimeout(() => show(badge), 350);
  }

  function refresh(badges: Badge[]) {
    if (!hovered) return;
    const match = badges.find(badge => badge.token === hovered?.token && badge.id === hovered.id);
    if (!match || match.x !== hovered.x || match.y !== hovered.y || match.size !== hovered.size) clear();
  }

  return { update, clear, refresh };
}
