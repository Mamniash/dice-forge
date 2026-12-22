import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, IconButton, MenuItem, Select, Stack, Tab, Tabs, TextField, Tooltip, Typography } from "@mui/material";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import RemoveIcon from "@mui/icons-material/Remove";
import AddIcon from "@mui/icons-material/Add";
import ClearIcon from "@mui/icons-material/Clear";
import { useEffect, useRef, useState } from "react";
import { RollResponse, RollTarget } from "./bridge";
import { selectedStyle, STYLE_KEY } from "./visual";
import { DiceStyle } from "../types/DiceStyle";
import { DiceType } from "../types/DiceType";
import { diceSets } from "../sets/diceSets";
import { DicePreview } from "../previews/DicePreview";
import { SIDES, Sides, Selection, Pool, emptySelection, poolNotation, updateSelection } from "./quickRoll";
import { MANUAL_SOURCE, submitRoll } from "./submitRoll";
import { HistoryEntry, historyKey, readHistory } from "./history";

const styles = diceSets.filter(set => set.id !== "all");
export const targetLabels: Record<RollTarget, string> = { everyone: "Все", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" };

export function RollPanel() {
  const [mode, setMode] = useState<"quick" | "formula">("quick");
  const [formula, setFormula] = useState("1d20");
  const [pool, setPool] = useState<Pool>({});
  const [target, setTarget] = useState<RollTarget>("everyone");
  const [style, setStyle] = useState<DiceStyle>(selectedStyle);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  const storageKey = useRef("");
  const notation = mode === "quick" ? poolNotation(pool) : formula;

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
    const offResult = OBR.broadcast.onMessage(`${MANUAL_SOURCE}/roll-result`, ({ data }) => {
      const response = data as RollResponse;
      if (response?.rollId === requestId.current) done();
    });
    const offError = OBR.broadcast.onMessage(`${MANUAL_SOURCE}/roll-error`, ({ data }) => {
      const response = data as { rollId?: string; error?: string };
      if (response?.rollId !== requestId.current) return;
      setError(response.error || "Ошибка броска"); done();
    });
    return () => { disposed = true; offResult(); offError(); clearTimeout(timeout.current); window.removeEventListener("storage", onStorage); };
  }, []);

  function changeStyle(value: DiceStyle) {
    setStyle(value);
    try { localStorage.setItem(STYLE_KEY, value); } catch { /* Storage may be unavailable. */ }
  }

  function changeDie(sides: Sides, change: Partial<Selection>) {
    setPool(previous => updateSelection(previous, sides, change));
    setError("");
  }

  async function roll() {
    if (busy || !notation.trim()) return;
    setError("");
    const rollId = crypto.randomUUID(); requestId.current = rollId; setBusy(true);
    try {
      const role = await submitRoll(rollId, notation, target);
      if (mode === "quick") setPool({});
      if (target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); return; }
      if (requestId.current === rollId) timeout.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }

  const recent = [...new Set(history.map(entry => entry.notation))].slice(0, 7);

  return <Box component="main" sx={{ height: "100vh", overflowY: "auto", px: 1.25, py: 1, bgcolor: "background.default" }}>
    <Stack spacing={1}>
      <Stack direction="row" gap={0.75} alignItems="center" sx={{ pb: 0.4 }}>
        <CasinoOutlinedIcon color="primary" fontSize="small" />
        <Typography variant="subtitle1" fontWeight={700} flex={1}>Dice Forge</Typography>
        <Select size="small" aria-label="Видимость" value={target} onChange={e => setTarget(e.target.value as RollTarget)}
          sx={{ fontSize: 12, "& .MuiSelect-select": { py: 0.65, pl: 1 } }}>
          {Object.entries(targetLabels).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        </Select>
      </Stack>
      <Tabs value={mode} onChange={(_, value) => { if (value === "formula" && poolNotation(pool)) setFormula(poolNotation(pool)); setMode(value); }}
        variant="fullWidth" sx={{ minHeight: 34, "& .MuiTab-root": { minHeight: 34, py: 0.25, textTransform: "none", fontSize: 13 } }}>
        <Tab value="quick" label="Кубики" /><Tab value="formula" label="Формула" />
      </Tabs>
      {mode === "quick" ? <Stack spacing={0.35} aria-label="Выбор кубиков">
        <Box component="div" sx={{ px: 0.65, display: "grid", gridTemplateColumns: "minmax(75px, 1fr) 75px 28px 75px", color: "text.secondary", textAlign: "center" }}>
          <Typography variant="caption" fontSize={10} textAlign="left">Кубик</Typography>
          <Typography variant="caption" fontSize={10}>Кол-во</Typography>
          <Typography variant="caption" fontSize={10}>П/М</Typography>
          <Typography variant="caption" fontSize={10}>Бонус</Typography>
        </Box>
        {SIDES.map(sides => <DieRow key={sides} sides={sides} style={style} selected={pool[sides] || emptySelection} change={update => changeDie(sides, update)} />)}
      </Stack> : <Stack spacing={1}>
        <TextField autoFocus multiline minRows={2} fullWidth size="small" label="Формула броска" value={formula}
          onChange={event => { setFormula(event.target.value); setError(""); }}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void roll(); } }} placeholder="2d20kh1+5" />
        {recent.length > 0 && <Box component="div">
          <Typography color="text.secondary" variant="caption">Недавние формулы</Typography>
          {recent.map(value => <Button key={value} fullWidth size="small" color="inherit" variant="text"
            onClick={() => setFormula(value)} sx={{ justifyContent: "flex-start", textTransform: "none", textAlign: "left", overflowWrap: "anywhere" }}>{value}</Button>)}
        </Box>}
      </Stack>}
      <Stack direction="row" spacing={0.75} alignItems="stretch">
        <Tooltip title="Очистить"><IconButton size="small" onClick={() => mode === "quick" ? setPool({}) : setFormula("")}
          sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}><ClearIcon /></IconButton></Tooltip>
        <Button fullWidth variant="contained" disabled={busy || !notation.trim()} onClick={() => void roll()}
          sx={{ justifyContent: "space-between", gap: 1, textTransform: "none", minHeight: 42, borderRadius: "8px" }}>
          <Typography fontWeight={700} fontSize={14}>{busy ? "Бросок…" : "Бросить"}</Typography>
          <Typography noWrap variant="caption" sx={{ maxWidth: "65%" }}>{notation}</Typography>
        </Button>
      </Stack>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
      <Select fullWidth size="small" aria-label="Набор кубиков" value={style} onChange={e => changeStyle(e.target.value as DiceStyle)}
        sx={{ "& .MuiSelect-select": { py: 0.7, pl: 1 } }}>
        {styles.map(set => <MenuItem key={set.id} value={set.dice[0].style}>
          <Stack direction="row" alignItems="center" gap={1}>
            <Box component="img" src={set.previewImage} alt="" sx={{ width: 25, height: 25, objectFit: "contain" }} />
            <Typography variant="body2">{set.name.replace(" dice", "").replace(/^./, c => c.toUpperCase())}</Typography>
            <Typography variant="caption" color="text.secondary">Набор</Typography>
          </Stack>
        </MenuItem>)}
      </Select>
    </Stack>
  </Box>;
}

function DieRow({ sides, style, selected, change }: { sides: Sides; style: DiceStyle; selected: Selection; change: (selection: Partial<Selection>) => void }) {
  const die = `D${sides}` as DiceType;
  const active = selected.count > 0;
  const control = { width: 25, height: 27, minWidth: 0, borderRadius: "6px" };
  return <Stack direction="row" gap={0.2} alignItems="center" data-testid={`dice-d${sides}`}
    sx={{ border: "1px solid", borderColor: active ? "primary.main" : "divider", borderRadius: "8px", minHeight: 39, px: 0.45,
      bgcolor: active ? "action.selected" : "background.paper" }}>
    <Tooltip title={`d${sides} · ЛКМ +1, ПКМ −1`}>
      <Button color="inherit" size="small" aria-label={`Добавить d${sides}`}
        onClick={() => change({ count: selected.count + 1 })} onContextMenu={event => { event.preventDefault(); change({ count: selected.count - 1 }); }}
        sx={{ px: 0.35, flex: 1, minWidth: 75, justifyContent: "flex-start", gap: 0.5, textTransform: "none" }}>
        <DicePreview diceType={die} diceStyle={style} size="small" />
        <Typography fontSize={12} fontWeight={600}>d{sides}</Typography>
      </Button>
    </Tooltip>
    <IconButton title={`Убрать d${sides}`} size="small" disabled={!active} onClick={() => change({ count: selected.count - 1 })} sx={control}><RemoveIcon fontSize="small" /></IconButton>
    <Typography textAlign="center" color={active ? "primary.main" : "text.disabled"} fontWeight={700} fontSize={13} width={21}>{selected.count}</Typography>
    <IconButton title={`Добавить ещё d${sides}`} size="small" onClick={() => change({ count: selected.count + 1 })} sx={control}><AddIcon fontSize="small" /></IconButton>
    <Tooltip title="Преимущество: ЛКМ. Помеха: ПКМ. Повторное нажатие сбрасывает.">
      <Button aria-label={`Преимущество или помеха d${sides}`} size="small" disabled={!active}
        color={selected.keep === "high" ? "success" : selected.keep === "low" ? "warning" : "inherit"}
        onClick={() => change({ keep: selected.keep === "high" ? "normal" : "high" })}
        onContextMenu={event => { event.preventDefault(); if (active) change({ keep: selected.keep === "low" ? "normal" : "low" }); }}
        sx={{ ...control, fontSize: 17, fontWeight: 700, border: "1px solid", borderColor: "divider" }}>
        {selected.keep === "high" ? "↑" : selected.keep === "low" ? "↓" : "⇅"}
      </Button>
    </Tooltip>
    <IconButton title={`Уменьшить бонус d${sides}`} size="small" disabled={!active} sx={control} onClick={() => change({ bonus: selected.bonus - 1 })}><RemoveIcon fontSize="small" /></IconButton>
    <Typography width={23} textAlign="center" fontSize={12} color={active ? "text.primary" : "text.disabled"}>{selected.bonus > 0 ? "+" : ""}{selected.bonus}</Typography>
    <IconButton title={`Увеличить бонус d${sides}`} size="small" disabled={!active} sx={control} onClick={() => change({ bonus: selected.bonus + 1 })}><AddIcon fontSize="small" /></IconButton>
  </Stack>;
}
