import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, ButtonGroup, Chip, Collapse, Divider, FormControl, IconButton, InputLabel, MenuItem, Select, Stack, TextField, Tooltip, Typography } from "@mui/material";
import DeleteSweepOutlinedIcon from "@mui/icons-material/DeleteSweepOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryIcon from "@mui/icons-material/History";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import { useEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { ROLL, RollResponse, RollTarget } from "./bridge";
import { HistoryEntry, historyKey, readHistory } from "./history";
import { parseNotation } from "./notation";
import { selectedStyle, STYLE_KEY } from "./visual";
import { DiceStyle } from "../types/DiceStyle";
import { diceSets } from "../sets/diceSets";

const SOURCE = getPluginId("formula");
const SIDES = [4, 6, 8, 10, 12, 20, 100];
const styles = diceSets.filter(set => set.id !== "all");
const targetLabels: Record<RollTarget, string> = { everyone: "Все", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" };

export function RollPanel() {
  const [notation, setNotation] = useState("1d20");
  const [pool, setPool] = useState<Record<number, number>>({});
  const [target, setTarget] = useState<RollTarget>("everyone");
  const [style, setStyle] = useState<DiceStyle>(selectedStyle);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  const storageKey = useRef("");

  useEffect(() => {
    let disposed = false;
    function refresh() { if (storageKey.current) setHistory(readHistory(storageKey.current)); }
    void OBR.player.getId().then(id => {
      if (disposed) return;
      storageKey.current = historyKey(OBR.room.id, id);
      refresh();
    }).catch(console.error);
    function onStorage(event: StorageEvent) { if (event.key === storageKey.current) refresh(); }
    window.addEventListener("storage", onStorage);
    function done() { requestId.current = null; clearTimeout(timeout.current); setBusy(false); refresh(); }
    const offResult = OBR.broadcast.onMessage(`${SOURCE}/roll-result`, ({ data }) => {
      const response = data as RollResponse;
      if (response?.rollId !== requestId.current) return;
      setStatus(`Результат: ${response.result.totalValue}`); done();
    });
    const offError = OBR.broadcast.onMessage(`${SOURCE}/roll-error`, ({ data }) => {
      const response = data as { rollId?: string; error?: string };
      if (response?.rollId !== requestId.current) return;
      setError(response.error || "Ошибка броска"); done();
    });
    return () => { disposed = true; offResult(); offError(); clearTimeout(timeout.current); window.removeEventListener("storage", onStorage); };
  }, []);

  function addDie(sides: number, step = 1) {
    const next = { ...pool, [sides]: Math.max(0, Math.min(50, (pool[sides] || 0) + step)) };
    setPool(next);
    setNotation(SIDES.filter(s => next[s]).map(s => `${next[s]}d${s}`).join("+"));
  }

  function editFormula(value: string) { setNotation(value); setPool({}); setError(""); }
  function changeStyle(value: DiceStyle) {
    setStyle(value);
    try { localStorage.setItem(STYLE_KEY, value); } catch { /* Storage may be unavailable. */ }
  }

  function d20(mode: "" | "kh1" | "kl1") {
    const modifier = /^(?:1d20|2d20(?:kh1|kl1))\s*([+-]\s*\d+)?$/i.exec(notation.trim())?.[1] || "";
    editFormula(`${mode ? "2d20" + mode : "1d20"}${modifier}`);
  }

  async function roll() {
    if (busy) return;
    setError(""); setStatus("");
    try { parseNotation(notation); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return; }
    const rollId = crypto.randomUUID(); requestId.current = rollId; setBusy(true);
    try {
      const [playerId, playerName, role] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.player.getRole()]);
      await OBR.broadcast.sendMessage(ROLL, { rollId, playerId, playerName, rollTarget: target, diceNotation: notation, showResults: true, source: SOURCE, timestamp: Date.now() }, { destination: target === "gm_only" ? "ALL" : "LOCAL" });
      if (target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); setStatus("Бросок передан мастеру"); return; }
      if (requestId.current === rollId) timeout.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }

  return <Box component="main" sx={{ height: "100vh", overflowY: "auto", px: 1.65, py: 1.4 }}>
    <Stack spacing={1.4}>
      <Stack direction="row" gap={1} alignItems="center">
        <CasinoOutlinedIcon color="primary" />
        <Typography variant="h6" fontSize="1.15rem" fontWeight={700} flex={1}>Dice Forge</Typography>
      </Stack>
      <Stack direction="row" gap={0.75} alignItems="center">
        <FormControl size="small" sx={{ flex: 1, minWidth: 0 }}>
          <InputLabel id="style-label">Набор</InputLabel>
          <Select labelId="style-label" label="Набор" value={style} onChange={e => changeStyle(e.target.value as DiceStyle)}>
            {styles.map(set => <MenuItem key={set.id} value={set.dice[0].style}>
              <Stack direction="row" alignItems="center" gap={1}>
                <Box component="img" src={set.previewImage} alt="" sx={{ width: 25, height: 25, objectFit: "contain" }} />
                <Typography variant="body2">{set.name.replace(" dice", "").replace(/^./, c => c.toUpperCase())}</Typography>
              </Stack>
            </MenuItem>)}
          </Select>
        </FormControl>
        <FormControl size="small" sx={{ flex: 1.15, minWidth: 0 }}>
          <InputLabel id="target-label">Видимость</InputLabel>
          <Select labelId="target-label" label="Видимость" value={target} onChange={e => setTarget(e.target.value as RollTarget)}>
            {Object.entries(targetLabels).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
          </Select>
        </FormControl>
      </Stack>
      <Box component="div" sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 0.65 }}>
        {SIDES.map(sides => <Button key={sides} size="small" variant={pool[sides] ? "contained" : "outlined"}
          title="ЛКМ +1, ПКМ −1" onClick={() => addDie(sides)} onContextMenu={event => { event.preventDefault(); addDie(sides, -1); }}
          sx={{ minWidth: 0, py: 0.65, whiteSpace: "nowrap" }}>
          {pool[sides] ? `${pool[sides]}×` : ""}d{sides}
        </Button>)}
        <Tooltip title="Очистить формулу"><IconButton onClick={() => editFormula("")} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}><DeleteSweepOutlinedIcon fontSize="small" /></IconButton></Tooltip>
      </Box>
      <ButtonGroup size="small" fullWidth aria-label="Бросок d20">
        <Button onClick={() => d20("kl1")} color="warning">Помеха</Button>
        <Button onClick={() => d20("")}>Обычн.</Button>
        <Button onClick={() => d20("kh1")} color="success">Преим.</Button>
      </ButtonGroup>
      <TextField fullWidth size="small" label="Формула" value={notation} onChange={event => editFormula(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") void roll(); }} placeholder="2d20kh1+5" />
      <Button fullWidth variant="contained" size="large" disabled={busy || !notation.trim()} onClick={() => void roll()} startIcon={<CasinoOutlinedIcon />}>
        {busy ? "Бросок…" : "Бросить"}
      </Button>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
      {status && <Typography variant="body2" color="text.secondary" textAlign="center">{status}</Typography>}
      <Divider />
      <Button fullWidth color="inherit" size="small" onClick={() => setHistoryOpen(open => !open)}
        startIcon={<HistoryIcon />} endIcon={<ExpandMoreIcon sx={{ transform: historyOpen ? "rotate(180deg)" : "none" }} />}
        sx={{ justifyContent: "space-between", textTransform: "none" }}>История бросков</Button>
      <Collapse in={historyOpen} unmountOnExit>
        <Stack spacing={1}>
          {history.length === 0 && <Typography variant="body2" color="text.secondary">Бросков пока нет.</Typography>}
          {history.map(entry => <HistoryRow key={entry.id} entry={entry} onRepeat={() => { editFormula(entry.notation); setTarget(entry.target); }} />)}
        </Stack>
      </Collapse>
    </Stack>
  </Box>;
}

function HistoryRow({ entry, onRepeat }: { entry: HistoryEntry; onRepeat: () => void }) {
  const [expanded, setExpanded] = useState(false);
  return <Box component="div" sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, px: 1, py: 0.75 }}>
    <Button fullWidth color="inherit" onClick={() => setExpanded(open => !open)} sx={{ padding: 0, textTransform: "none", justifyContent: "space-between", textAlign: "left" }}>
      <Box component="div" sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="subtitle2" noWrap>{entry.name}</Typography>
        <Typography display="block" color="text.secondary" variant="caption" noWrap>{entry.notation}</Typography>
      </Box>
      <Typography fontWeight={700} variant="h6" ml={1}>{entry.total}</Typography>
      <ExpandMoreIcon fontSize="small" sx={{ transform: expanded ? "rotate(180deg)" : "none" }} />
    </Button>
    <Collapse in={expanded}>
      <Typography variant="caption" display="block" sx={{ overflowWrap: "anywhere", mt: 0.5 }}>{entry.summary}</Typography>
      <Stack direction="row" alignItems="center" justifyContent="space-between" mt={0.7}>
        <Chip size="small" label={targetLabels[entry.target]} />
        <Typography color="text.secondary" variant="caption">{new Date(entry.timestamp).toLocaleTimeString("ru-RU")}</Typography>
        <Button size="small" onClick={onRepeat}>Повторить</Button>
      </Stack>
    </Collapse>
  </Box>;
}
