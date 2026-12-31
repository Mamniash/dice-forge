import type { Image, Item, Vector2 } from "@owlbear-rodeo/sdk";
import { Condition, conditionIds, conditionKey, readConditions } from "./conditions";

export interface Badge extends Vector2 {
  originX: number;
  originY: number;
  id: Condition;
  token: string;
  size: number;
  angle: number;
  radiusX: number;
  radiusY: number;
}

// Hit testing follows the attached paths that have actually been drawn.
export const displayedBadges = new Map<string, Badge>();

export function badgeKey(badge: Badge) {
  return badge.token + "/" + badge.id;
}

export function visibleBadges(layout: Badge[]) {
  const result: Badge[] = [];
  for (const badge of layout) {
    const shown = displayedBadges.get(badgeKey(badge));
    if (!shown) continue;
    result.push({
      ...shown,
      x: shown.x + badge.originX - shown.originX,
      y: shown.y + badge.originY - shown.originY,
    });
  }
  return result;
}

export function conditionLayout(items: Item[], dpi: number) {
  const badges: Badge[] = [];
  for (const token of items) {
    if (token.visible === false || token.layer !== "CHARACTER" || !token.metadata[conditionKey]) continue;
    const state = readConditions(token.metadata);
    const ids = conditionIds.filter(id => state[id]);
    if (!ids.length) continue;
    const image = token.type === "IMAGE" ? token as Image : undefined;
    const factor = image?.grid.dpi ? dpi / image.grid.dpi : 1;
    const sx = factor * token.scale.x;
    const sy = factor * token.scale.y;
    const width = Math.abs((image?.image.width || dpi) * sx);
    const height = Math.abs((image?.image.height || dpi) * sy);
    const dx = image ? (image.image.width / 2 - image.grid.offset.x) * sx : 0;
    const dy = image ? (image.image.height / 2 - image.grid.offset.y) * sy : 0;
    const rotation = token.rotation * Math.PI / 180;
    const x = token.position.x + dx * Math.cos(rotation) - dy * Math.sin(rotation);
    const y = token.position.y + dx * Math.sin(rotation) + dy * Math.cos(rotation);
    const step = Math.min(.45, 2.4 / Math.max(1, ids.length - 1));
    const diameter = Math.min(width, height);
    // Grow with the square root of the token size, leaving room for crowded arcs.
    const preferred = .22 * Math.min(diameter, Math.sqrt(diameter * dpi));
    const size = Math.min(preferred, diameter * step * .49);
    ids.forEach((id, index) => {
      const angle = -Math.PI / 2 - 1.2 + step * index;
      const radiusX = width / 2 + size * .32;
      const radiusY = height / 2 + size * .32;
      badges.push({
        originX: token.position.x, originY: token.position.y,
        id, token: token.id, size, angle, radiusX, radiusY,
        x: x + radiusX * Math.cos(angle),
        y: y + radiusY * Math.sin(angle),
      });
    });
  }
  return badges;
}

export function badgeAt(badges: Badge[], point: Vector2) {
  for (let index = badges.length - 1; index >= 0; index--) {
    const badge = badges[index];
    if (Math.hypot(point.x - badge.x, point.y - badge.y) <= badge.size / 2) return badge;
  }
}
