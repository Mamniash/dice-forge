import OBR from "@owlbear-rodeo/sdk";
import { Box, Button, IconButton, Stack, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { useState } from "react";
import { diceSets } from "../sets/diceSets";
import type { DiceStyle } from "../types/DiceStyle";
import { getPluginId } from "../plugin/getPluginId";
import { selectedStyle, STYLE_KEY } from "./visual";
import "./panelMotion.css";

export const PRESET_MODAL = getPluginId("presets");
const styles = diceSets.filter(set => set.id !== "all");

export function warmPresetPreviews() {
  for (const set of styles) { const image = new Image(); image.src = set.previewImage; }
}

export function PresetPanel() {
  const [style, setStyle] = useState(selectedStyle);
  const close = () => OBR.modal.close(PRESET_MODAL);
  function select(value: DiceStyle) {
    setStyle(value);
    try { localStorage.setItem(STYLE_KEY, value); } catch {}
    void close();
  }
  return <Box component="div" className="df-preset-panel df-roll-panel" sx={{ p: 2, height: "100vh", overflowY: "auto" }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" mb={1.5}>
      <Typography variant="h6" fontWeight={650}>Наборы кубиков</Typography>
      <IconButton title="Закрыть" aria-label="Закрыть" onClick={() => void close()}><CloseIcon /></IconButton>
    </Stack>
    <Box component="div" sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 1 }}>
      {styles.map(set => {
        const value = set.dice[0].style;
        const active = style === value;
        return <Button key={set.id} color="inherit" aria-pressed={active} onClick={() => select(value)} className="df-preset-tile"
          sx={{ position: "relative", minWidth: 0, py: 1.5, flexDirection: "column", gap: 1, borderRadius: "12px", border: "1px solid", borderColor: active ? "primary.main" : "divider", bgcolor: active ? "action.selected" : "background.paper", textTransform: "capitalize" }}>
          {active && <CheckCircleIcon color="primary" sx={{ position: "absolute", right: 6, top: 6, fontSize: 17 }} />}
          <img src={set.previewImage} alt="" width={58} height={58} style={{ objectFit: "contain" }} />
          {set.name.replace(" dice", "")}
        </Button>;
      })}
    </Box>
  </Box>;
}
