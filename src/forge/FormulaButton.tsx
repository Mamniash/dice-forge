import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, List, ListItemButton, ListItemText, MenuItem, Stack, TextField, Tooltip, Typography } from "@mui/material";
import CalculateIcon from "@mui/icons-material/CalculateOutlined";
import { useEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { ROLL, RollResponse, RollTarget } from "./bridge";
import { FORMULA_HISTORY } from "./ExternalRolls";
import { parseNotation } from "./notation";

const SOURCE = getPluginId("formula");
type History = { notation: string; total: number; summary: string; target: RollTarget };

function readHistory(): History[] {
  try { const data = JSON.parse(localStorage.getItem(FORMULA_HISTORY) || "[]"); return Array.isArray(data) ? data.slice(0, 10) : []; }
  catch { return []; }
}

export function FormulaButton() {
  const [open, setOpen] = useState(false);
  const [notation, setNotation] = useState("1d20");
  const [target, setTarget] = useState<RollTarget>("everyone");
  const [history, setHistory] = useState<History[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    function done() { requestId.current = null; clearTimeout(timeout.current); setBusy(false); setHistory(readHistory()); }
    const offResult = OBR.broadcast.onMessage(`${SOURCE}/roll-result`, ({ data }) => {
      const response = data as RollResponse;
      if (response?.rollId !== requestId.current) return;
      setResult(response.result.rollSummary); done();
    });
    const offError = OBR.broadcast.onMessage(`${SOURCE}/roll-error`, ({ data }) => {
      const response = data as { rollId?: string; error?: string };
      if (response?.rollId !== requestId.current) return;
      setError(response.error || "Ошибка броска"); done();
    });
    return () => { offResult(); offError(); clearTimeout(timeout.current); };
  }, []);

  async function roll() {
    if (busy) return;
    setError(""); setResult("");
    try { parseNotation(notation); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return; }
    const rollId = crypto.randomUUID(); requestId.current = rollId; setBusy(true);
    try {
      const [playerId, playerName, role] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.player.getRole()]);
      await OBR.broadcast.sendMessage(ROLL, { rollId, playerId, playerName, rollTarget: target, diceNotation: notation, showResults: true, source: SOURCE, timestamp: Date.now() }, { destination: target === "gm_only" ? "ALL" : "LOCAL" });
      if (target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); setResult("Бросок передан мастеру"); return; }
      timeout.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }

  return <>
    <Tooltip title="Бросок по формуле"><IconButton size="small" onClick={() => { setOpen(true); setHistory(readHistory()); }}><CalculateIcon /></IconButton></Tooltip>
    <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
      <DialogTitle>Dice Forge</DialogTitle>
      <DialogContent>
        <Stack gap={1.5} pt={0.75}>
          <TextField autoFocus fullWidth label="Формула" value={notation} onChange={e => setNotation(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void roll(); }} helperText="2d20kh1+5, 3d6+4, 4d6dl1" />
          <TextField select label="Кто видит бросок" value={target} onChange={e => setTarget(e.target.value as RollTarget)}>
            <MenuItem value="everyone">Все</MenuItem><MenuItem value="self">Только я</MenuItem><MenuItem value="dm">Я и мастер</MenuItem><MenuItem value="gm_only">Только мастер</MenuItem>
          </TextField>
          {error && <Alert severity="error">{error}</Alert>}
          {result && <Alert severity="success">{result}</Alert>}
          {history.length > 0 && <Box component="div"><Typography variant="subtitle2">Недавние броски</Typography><List dense sx={{ maxHeight: 180, overflowY: "auto" }}>
            {history.map((item, index) => <ListItemButton key={index} onClick={() => { setNotation(item.notation); setTarget(item.target); }}><ListItemText primary={item.notation} secondary={String(item.total)} /></ListItemButton>)}
          </List></Box>}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={() => setOpen(false)}>Закрыть</Button><Button variant="contained" disabled={busy} onClick={() => void roll()}>{busy ? "Бросок…" : "Бросить"}</Button></DialogActions>
    </Dialog>
  </>;
}
