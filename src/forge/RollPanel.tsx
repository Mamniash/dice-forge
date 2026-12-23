import OBR from "@owlbear-rodeo/sdk";
import { Alert, Badge, Box, Button, IconButton, MenuItem, Select, Stack, TextField, Tooltip, Typography } from "@mui/material";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutline";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import ClearIcon from "@mui/icons-material/Clear";
import EditNoteIcon from "@mui/icons-material/EditNote";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import PushPinIcon from "@mui/icons-material/PushPin";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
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
const TARGET_KEY = "com.mamniash.dice-forge/target";
const PINS_KEY = "com.mamniash.dice-forge/pinned-formulas";
export const targetLabels: Record<RollTarget, string> = { everyone: "Все", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" };

function readPins(): string[] {
  try { const values = JSON.parse(localStorage.getItem(PINS_KEY) || "[]"); return Array.isArray(values) ? values.filter(value => typeof value === "string").slice(0, 10) : []; }
  catch { return []; }
}
function readTarget(): RollTarget {
  try { const value = localStorage.getItem(TARGET_KEY); return value && value in targetLabels ? value as RollTarget : "everyone"; }
  catch { return "everyone"; }
}

export function RollPanel() {
  const [mode, setMode] = useState<"quick" | "formula" | "presets">("quick");
  const [formula, setFormula] = useState("");
  const [pool, setPool] = useState<Pool>({});
  const [target, setTarget] = useState<RollTarget>(readTarget);
  const [style, setStyle] = useState<DiceStyle>(selectedStyle);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [pins, setPins] = useState<string[]>(readPins);
  const [help, setHelp] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  const storageKey = useRef("");
  const notation = mode === "formula" ? formula : poolNotation(pool);
  const expanded = mode !== "quick" || Boolean(notation) || Boolean(error);

  useEffect(() => {
    void OBR.action.setWidth(expanded ? 286 : 72).catch(console.warn);
    void OBR.action.setHeight(mode === "quick" ? 542 : mode === "presets" ? 450 : 590).catch(console.warn);
  }, [expanded, mode]);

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
    setStyle(value); setMode("quick");
    try { localStorage.setItem(STYLE_KEY, value); } catch {}
  }
  function changeTarget(value: RollTarget) {
    setTarget(value);
    try { localStorage.setItem(TARGET_KEY, value); } catch {}
  }
  function changeDie(sides: Sides, change: Partial<Selection>) {
    setPool(previous => updateSelection(previous, sides, change)); setError("");
  }
  function togglePin(value: string) {
    const next = pins.includes(value) ? pins.filter(item => item !== value) : [value, ...pins].slice(0, 10);
    setPins(next); try { localStorage.setItem(PINS_KEY, JSON.stringify(next)); } catch {}
  }
  function clear() { setPool({}); setFormula(""); setMode("quick"); setError(""); }
  async function roll() {
    if (busy || !notation.trim()) return;
    setError("");
    const rollId = crypto.randomUUID(); requestId.current = rollId; setBusy(true);
    try {
      const role = await submitRoll(rollId, notation, target);
      clear();
      if (target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); return; }
      if (requestId.current === rollId) timeout.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }
  const recent = [...new Set(history.map(entry => entry.notation))].filter(value => !pins.includes(value)).slice(0, 20);

  const formulaButton = <Tooltip title="Ввод формулы"><IconButton aria-label="Ввод формулы" onClick={() => { setFormula(poolNotation(pool)); setMode("formula"); setHelp(false); }}
    sx={{ width: 52, height: 47, color: "primary.main", border: "1px solid", borderColor: "divider", borderRadius: "11px" }}><EditNoteIcon /></IconButton></Tooltip>;
  const presetButton = <Tooltip title="Наборы кубиков"><IconButton aria-label="Наборы кубиков" onClick={() => setMode(mode === "presets" ? "quick" : "presets")}
    sx={{ width: 52, height: 47, border: "1px solid", borderColor: "divider", borderRadius: "11px" }}>
    <DicePreview diceType="D20" diceStyle={style} size="medium" />
  </IconButton></Tooltip>;

  return <Box component="main" sx={{ width: "100%", height: "100vh", overflowY: "auto", px: 0.75, py: 0.75 }}>
    <Stack spacing={0.75} sx={{ width: "100%" }}>
      {mode === "quick" && <Stack spacing={0.65} aria-label="Выбор кубиков">
        {SIDES.map(sides => <DieRow key={sides} sides={sides} style={style} selected={pool[sides] || emptySelection} change={update => changeDie(sides, update)} />)}
      </Stack>}
      {mode === "formula" && <Stack spacing={0.6}>
        <Stack direction="row" alignItems="center" gap={0.4}>
          <IconButton title="К кубикам" size="small" onClick={clear}><ArrowBackIcon fontSize="small" /></IconButton>
          <Typography variant="subtitle2" sx={{ flex: 1 }}>Формула</Typography>
          <IconButton size="small" title="Справка по формулам" onClick={() => setHelp(value => !value)}><HelpOutlineIcon fontSize="small" /></IconButton>
          {help && <Button size="small" onClick={() => setHelp(false)}>Закрыть</Button>}
        </Stack>
        <TextField autoFocus fullWidth multiline minRows={2} size="small" aria-label="Формула броска" value={formula}
          onChange={event => { setFormula(event.target.value); setError(""); }}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void roll(); } }} placeholder="2d20kh1+5" />
        <Box component="div" sx={{ maxHeight: 338, overflowY: "auto", border: "1px solid", borderColor: "divider", borderRadius: "8px" }}>
          {help ? <Stack spacing={0.9} p={1}>
            {["1d20+5 — проверка с бонусом", "2d20kh1 — преимущество", "2d20kl1 — помеха", "4d6dl1 — отбросить минимум", "1d6!:3 — до трёх взрывов", "3#1d20+2 — три броска", "1d20, 2d6 — отдельные броски"].map(line => <Typography key={line} variant="caption">{line}</Typography>)}
          </Stack> : [...pins, ...recent].map(value => <Stack key={value} direction="row" alignItems="center" sx={{ borderBottom: "1px solid", borderColor: "divider" }}>
            <Button fullWidth size="small" color="inherit" variant="text" onClick={() => setFormula(value)}
              sx={{ justifyContent: "flex-start", textTransform: "none", display: "block", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</Button>
            <IconButton size="small" title={pins.includes(value) ? "Открепить" : "Закрепить"} onClick={() => togglePin(value)} color={pins.includes(value) ? "primary" : "default"}><PushPinIcon fontSize="small" /></IconButton>
          </Stack>)}
          {!help && !pins.length && !recent.length && <Typography variant="caption" color="text.secondary" display="block" p={1}>Здесь будут недавние формулы</Typography>}
        </Box>
      </Stack>}
      {mode === "presets" && <Stack spacing={0.75}>
        <Stack direction="row" alignItems="center"><IconButton size="small" title="Назад" onClick={() => setMode("quick")}><ArrowBackIcon fontSize="small" /></IconButton><Typography variant="subtitle2">Наборы кубиков</Typography></Stack>
        <Box component="div" sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
          {styles.map(set => <Button key={set.id} color="inherit" variant="outlined" onClick={() => changeStyle(set.dice[0].style)}
            sx={{ flexDirection: "column", gap: 0.5, py: 1.15, borderRadius: "10px", borderColor: style === set.dice[0].style ? "primary.main" : "divider", bgcolor: style === set.dice[0].style ? "action.selected" : "background.paper", textTransform: "none" }}>
            <Box component="img" src={set.previewImage} alt="" sx={{ width: 44, height: 44, objectFit: "contain" }} />
            {set.name.replace(" dice", "").replace(/^./, c => c.toUpperCase())}
          </Button>)}
        </Box>
      </Stack>}
      {mode !== "presets" && <>
        {expanded ? <Stack direction="row" alignItems="stretch" gap={0.55}>
          <IconButton title="Очистить" aria-label="Очистить" size="small" onClick={clear} sx={{ width: 42, borderRadius: "9px", border: "1px solid", borderColor: "divider" }}><ClearIcon /></IconButton>
          <Button fullWidth variant="contained" disabled={busy || !notation.trim()} onClick={() => void roll()}
            sx={{ flex: 1, flexDirection: "column", alignItems: "flex-start", minWidth: 0, textTransform: "none", minHeight: 43, borderRadius: "8px", px: 1 }}>
            <Typography fontSize={13} fontWeight={700}>{busy ? "Бросок…" : "Бросить"}</Typography>
            <Typography noWrap variant="caption" sx={{ maxWidth: "100%" }}>{notation}</Typography>
          </Button>
          <Select size="small" title="Кто видит бросок" aria-label="Видимость" value={target} onChange={e => changeTarget(e.target.value as RollTarget)}
            sx={{ maxWidth: 90, fontSize: 11, "& .MuiSelect-select": { pl: 0.6, pr: "22px!important" } }}>
            {Object.entries(targetLabels).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
          </Select>
        </Stack> : formulaButton}
        {expanded && mode === "quick" && <Stack direction="row" gap={0.7}>{formulaButton}{presetButton}</Stack>}
        {!expanded && presetButton}
        {expanded && mode === "formula" && presetButton}
      </>}
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Stack>
  </Box>;
}

function DieRow({ sides, style, selected, change }: { sides: Sides; style: DiceStyle; selected: Selection; change: (selection: Partial<Selection>) => void }) {
  const die = `D${sides}` as DiceType;
  const active = selected.count > 0;
  const control = { width: 28, height: 31, minWidth: 0, borderRadius: "7px" };
  function keep(mode: "high" | "low") {
    const next = selected.keep === mode ? selected.extra + 1 : selected.keep === "normal" ? 1 : selected.extra - 1;
    change({ keep: next > 0 ? (selected.keep === "normal" || selected.keep === mode ? mode : selected.keep) : "normal", extra: Math.max(0, next) });
  }
  return <Stack direction="row" gap={0.45} alignItems="center" data-testid={`dice-d${sides}`}
    sx={{ width: "fit-content", maxWidth: "100%", minHeight: 55, bgcolor: active ? "action.selected" : "transparent", borderRadius: "10px" }}>
    <Tooltip title={`d${sides} · ЛКМ +1, ПКМ −1`}>
      <Button color="inherit" size="small" aria-label={`Добавить d${sides}`}
        onClick={() => change({ count: selected.count + 1 })} onContextMenu={event => { event.preventDefault(); change({ count: selected.count - 1 }); }}
        sx={{ width: 54, height: 53, flexShrink: 0, minWidth: 0, justifyContent: "center", flexDirection: "column", gap: 0,
          textTransform: "none", border: "1px solid", borderColor: active ? "primary.main" : "divider", borderRadius: "11px", bgcolor: active ? "action.selected" : "background.paper", py: 0.25 }}>
        <Badge badgeContent={selected.count} color="primary" overlap="circular"><DicePreview diceType={die} diceStyle={style} size="medium" /></Badge>
        <Typography fontSize={10} lineHeight={1.1} fontWeight={600}>d{sides}</Typography>
      </Button>
    </Tooltip>
    {active && <>
      <Tooltip title="ЛКМ + преимущество, ПКМ + помеха; противоположное нажатие уменьшает количество">
        <Button aria-label={`Преимущество или помеха d${sides}`} size="small"
          color={selected.keep === "high" ? "success" : selected.keep === "low" ? "warning" : "inherit"}
          onClick={() => keep("high")} onContextMenu={event => { event.preventDefault(); keep("low"); }}
          sx={{ ...control, fontSize: 15, fontWeight: 700, border: "1px solid", borderColor: "divider" }}>
          {selected.keep === "high" ? `↑${selected.extra}` : selected.keep === "low" ? `↓${selected.extra}` : "⇅"}
        </Button>
      </Tooltip>
      <IconButton title={`Уменьшить бонус d${sides}`} size="small" sx={control} onClick={() => change({ bonus: selected.bonus - 1 })}><RemoveCircleOutlineIcon fontSize="small" /></IconButton>
      <Typography width={23} textAlign="center" fontSize={12}>{selected.bonus > 0 ? "+" : ""}{selected.bonus}</Typography>
      <IconButton title={`Увеличить бонус d${sides}`} size="small" sx={control} onClick={() => change({ bonus: selected.bonus + 1 })}><AddCircleOutlineIcon fontSize="small" /></IconButton>
      <Tooltip title="Взрывные кубики: ЛКМ +1, ПКМ −1">
        <IconButton size="small" aria-label={`Взрывы d${sides}`} sx={control} color={selected.explosions ? "warning" : "default"}
          onClick={() => change({ explosions: selected.explosions + 1 })} onContextMenu={event => { event.preventDefault(); change({ explosions: selected.explosions - 1 }); }}>
          <Badge badgeContent={selected.explosions} color="warning"><LocalFireDepartmentOutlinedIcon fontSize="small" /></Badge>
        </IconButton>
      </Tooltip>
    </>}
  </Stack>;
}
