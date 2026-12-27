import OBR from "@owlbear-rodeo/sdk";
import { useEffect, useState } from "react";
import { watchPause } from "./pause";

export function PauseIndicator() {
  const [visible, setVisible] = useState(false);
  useEffect(() => watchPause((paused, gm) => setVisible(paused && gm)), []);
  if (!visible) return null;
  return <div className="df-pause df-pause-gm" role="status">
    <span className="df-pause-label">Пауза</span>
  </div>;
}
