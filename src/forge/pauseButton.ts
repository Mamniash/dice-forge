import OBR from "@owlbear-rodeo/sdk";
import { pauseKey, watchPause } from "./pause";

export function registerPauseButton() {
  let switching = false;
  let appearance = Promise.resolve();
  watchPause((paused, gm) => {
    const icon = paused ? "/resume.svg" : "/pause.svg";
    const title = gm ? (paused ? "Продолжить игру" : "Поставить игру на паузу")
      : (paused ? "Игра на паузе" : "Пауза доступна мастеру");
    appearance = appearance.then(async () => {
      await Promise.all([OBR.action.setIcon(icon), OBR.action.setTitle(title)]);
    }).catch(console.warn);
  });

  OBR.action.onOpenChange(open => {
    if (!open) return;
    void OBR.action.close().catch(console.warn);
    if (switching) return;
    switching = true;
    void toggle().catch(console.warn).finally(() => { switching = false; });
  });
}

async function toggle() {
  if (await OBR.player.getRole() !== "GM") return;
  const metadata = await OBR.room.getMetadata();
  await OBR.room.setMetadata({ [pauseKey]: metadata[pauseKey] !== true });
}
