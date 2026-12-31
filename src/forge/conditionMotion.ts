import type { Badge } from "./conditionLayout";

export interface Pose {
  badge: Badge;
  opacity: number;
}

export function samePosition(a: Badge, b: Badge) {
  return a.size === b.size && Math.abs((a.x - a.originX) - (b.x - b.originX)) < 0.001 &&
    Math.abs((a.y - a.originY) - (b.y - b.originY)) < 0.001;
}

function ease(value: number) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

export function badgePose(start: Pose, target: Badge | undefined, elapsed: number): Pose {
  if (!target) return { badge: start.badge, opacity: start.opacity * (1 - ease(elapsed / 85)) };
  if (elapsed >= 150) return { badge: target, opacity: 1 };
  const from = start.badge;
  const movement = ease((elapsed - 30) / 120);
  const reveal = ease((elapsed - 35) / 115);
  return {
    badge: {
      ...target,
      x: target.x + (from.x - from.originX - target.x + target.originX) * (1 - movement),
      y: target.y + (from.y - from.originY - target.y + target.originY) * (1 - movement),
      size: from.size + (target.size - from.size) * movement,
    },
    opacity: start.opacity + (1 - start.opacity) * reveal,
  };
}
