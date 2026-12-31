import { badgeKey, type Badge } from "./conditionLayout";

export function conditionClicks(remove: (badge: Badge) => void) {
  let pressed: Badge | undefined;
  let previous: { key: string; time: number } | undefined;

  function reset() {
    pressed = undefined;
    previous = undefined;
  }

  function down(badge?: Badge) {
    pressed = badge;
    if (!badge || previous?.key !== badgeKey(badge)) previous = undefined;
  }

  function up(badge: Badge | undefined, time: number) {
    const first = pressed;
    pressed = undefined;
    if (!first || !badge || badgeKey(first) !== badgeKey(badge)) {
      reset();
      return;
    }
    const key = badgeKey(badge);
    if (previous?.key === key && time - previous.time <= 400) {
      reset();
      remove(badge);
    } else {
      previous = { key, time };
    }
  }
  return { down, up, reset };
}
