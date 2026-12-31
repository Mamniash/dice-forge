import type { Badge } from "./conditionLayout";

export function sameLayout(a: Badge | undefined, b: Badge) {
  return a?.angle === b.angle && a.size === b.size && a.radiusX === b.radiusX && a.radiusY === b.radiusY;
}

export function badgeFrame(from: Badge | undefined, to: Badge | undefined, progress: number) {
  const start = from ?? to!;
  const end = to ?? start;
  const slide = from && to && start.angle !== end.angle;
  const opacity = !from ? progress : !to ? 1 - progress : 1;
  const size = start.size + (end.size - start.size) * progress;
  const scale = size / 32 * (0.8 + opacity * 0.2) * (slide ? 1 - 0.1 * Math.sin(Math.PI * progress) : 1);
  return {
    x: start.x + (end.x - start.x) * progress,
    y: start.y + (end.y - start.y) * progress,
    scale, opacity, moving: !sameLayout(start, end),
  };
}
