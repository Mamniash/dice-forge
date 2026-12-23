import OBR from "@owlbear-rodeo/sdk";
import { Alert, Badge, Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from "@mui/material";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutline";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import ClearIcon from "@mui/icons-material/Clear";
import EditNoteIcon from "@mui/icons-material/EditNote";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import PushPinIcon from "@mui/icons-material/PushPin";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import CheckIcon from "@mui/icons-material/Check";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import SecurityOutlinedIcon from "@mui/icons-material/SecurityOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RollResponse, RollTarget } from "./bridge";
import { selectedStyle, STYLE_KEY } from "./visual";
import { DiceStyle } from "../types/DiceStyle";
import { DiceType } from "../types/DiceType";
import { diceSets } from "../sets/diceSets";
import { DicePreview } from "../previews/DicePreview";
import { SIDES, Sides, Selection, Pool, emptySelection, poolNotation, updateSelection } from "./quickRoll";
import { MANUAL_SOURCE, submitRoll } from "./submitRoll";
import { HistoryEntry, historyKey, readHistory } from "./history";
import { useFrameSize, useHostSize } from "./useHostSize";
import "./panelMotion.css";

const styles = diceSets.filter(set => set.id !== "all");
const TARGET_KEY = "com.mamniash.dice-forge/target";
const PINS_KEY = "com.mamniash.dice-forge/pinned-formulas";
export const targetLabels: Record<RollTarget, string> = { everyone: "Все", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" };
const targetIcons = { everyone: GroupsOutlinedIcon, self: PersonOutlineIcon, dm: SecurityOutlinedIcon, gm_only: VisibilityOffOutlinedIcon };
const setActionWidth = (width: number) => OBR.action.setWidth(width);
const setActionHeight = (height: number) => OBR.action.setHeight(height);
const WIDE = 286;
const NARROW = 72;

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
  const { width } = useFrameSize();
  const wide = width >= WIDE - 8;
  const resize = useHostSize(setActionWidth, setActionHeight);

  useLayoutEffect(() => {
    // Keep the height stable during the normal roll interaction, and collapse only after the controls fade out.
    const height = mode === "formula" ? 590 : mode === "presets" ? 450 : 542;
    if (expanded) { resize(WIDE, height); return; }
    const timer = window.setTimeout(() => resize(NARROW, height), wide ? 115 : 0);
    return () => clearTimeout(timer);
  }, [expanded, mode, resize, wide]);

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
  const changeDie = useCallback((sides: Sides, change: Partial<Selection>) => {
    setPool(previous => updateSelection(previous, sides, change)); setError("");
  }, []);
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
    <Stack spacing={0.75} className="df-roll-panel" sx={{ width: "100%" }}>
      {(mode === "quick" || !wide) && <Stack spacing={0.65} aria-label="Выбор кубиков">
        {SIDES.map(sides => <DieRow key={sides} sides={sides} style={style} selected={pool[sides] || emptySelection} wide={wide && expanded} onChange={changeDie} />)}
      </Stack>}
      {mode === "formula" && wide && <Stack spacing={0.6} className="df-slide-in">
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
      {mode === "presets" && wide && <Stack spacing={0.75} className="df-slide-in">
        <Stack direction="row" alignItems="center"><IconButton size="small" title="Назад" onClick={() => setMode("quick")}><ArrowBackIcon fontSize="small" /></IconButton><Typography variant="subtitle2">Наборы кубиков</Typography></Stack>
        <Box component="div" sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
          {styles.map(set => <Button key={set.id} color="inherit" variant="outlined" onClick={() => changeStyle(set.dice[0].style)}
            sx={{ flexDirection: "column", gap: 0.5, py: 1.15, borderRadius: "10px", borderColor: style === set.dice[0].style ? "primary.main" : "divider", bgcolor: style === set.dice[0].style ? "action.selected" : "background.paper", textTransform: "none" }}>
            <Box component="img" src={set.previewImage} alt="" sx={{ width: 44, height: 44, objectFit: "contain" }} />
            {set.name.replace(" dice", "").replace(/^./, c => c.toUpperCase())}
          </Button>)}
        </Box>
      </Stack>}
      {(mode !== "presets" || !wide) && <>
        {expanded && wide ? <RollBar notation={notation} target={target} onTarget={changeTarget} onClear={clear} onRoll={() => void roll()} busy={busy} /> : formulaButton}
        {expanded && wide && mode === "quick" && <Stack direction="row" gap={0.7} className="df-slide-in">{formulaButton}{presetButton}</Stack>}
        {(!expanded || !wide) && presetButton}
        {expanded && wide && mode === "formula" && presetButton}
      </>}
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Stack>
  </Box>;
}

const DieRow = memo(function DieRow({ sides, style, selected, wide, onChange }: { sides: Sides; style: DiceStyle; selected: Selection; wide: boolean; onChange: (sides: Sides, selection: Partial<Selection>) => void }) {
  const die = `D${sides}` as DiceType;
  const active = selected.count > 0;
  const control = { width: 28, height: 31, minWidth: 0, borderRadius: "7px" };
  const change = (selection: Partial<Selection>) => onChange(sides, selection);
  function keep(mode: "high" | "low") {
    const next = selected.keep === mode ? selected.extra + 1 : selected.keep === "normal" ? 1 : selected.extra - 1;
    change({ keep: next > 0 ? (selected.keep === "normal" || selected.keep === mode ? mode : selected.keep) : "normal", extra: Math.max(0, next) });
  }
  return <Stack direction="row" gap={0.45} alignItems="center" data-testid={`dice-d${sides}`}
    sx={{ width: "100%", minHeight: 55, bgcolor: active && wide ? "action.selected" : "transparent", borderRadius: "10px", transition: "background-color 130ms ease" }}>
    <Tooltip title={`d${sides} · ЛКМ +1, ПКМ −1`} enterDelay={650} leaveDelay={0} disableInteractive disableFocusListener>
      <Button color="inherit" size="small" aria-label={`Добавить d${sides}`}
        onClick={() => change({ count: selected.count + 1 })} onContextMenu={event => { event.preventDefault(); change({ count: selected.count - 1 }); }}
        className="df-die-button" aria-pressed={active} sx={{ width: 54, height: 53, flexShrink: 0, minWidth: 0, justifyContent: "center", flexDirection: "column", gap: 0,
          textTransform: "none", border: "1px solid", borderColor: active ? "primary.main" : "divider", borderRadius: "11px", bgcolor: active ? "action.selected" : "background.paper", py: 0.25 }}>
        <Badge badgeContent={selected.count} color="primary" overlap="circular"><DicePreview diceType={die} diceStyle={style} size="medium" /></Badge>
        <Typography fontSize={10} lineHeight={1.1} fontWeight={600}>d{sides}</Typography>
      </Button>
    </Tooltip>
    {active && wide && <Stack direction="row" alignItems="center" justifyContent="space-evenly" flex={1} alignSelf="stretch" minWidth={0} className="df-slide-in" sx={{ pr: 0.35 }}>
      <Tooltip title="Преимущество — ЛКМ, помеха — ПКМ" enterDelay={450} leaveDelay={0} disableInteractive disableFocusListener>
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
      <Tooltip title="Взрывы: ЛКМ +1, ПКМ −1" enterDelay={450} leaveDelay={0} disableInteractive disableFocusListener>
        <IconButton size="small" aria-label={`Взрывы d${sides}`} sx={control} color={selected.explosions ? "warning" : "default"}
          onClick={() => change({ explosions: selected.explosions + 1 })} onContextMenu={event => { event.preventDefault(); change({ explosions: selected.explosions - 1 }); }}>
          <Badge badgeContent={selected.explosions} color="warning"><LocalFireDepartmentOutlinedIcon fontSize="small" /></Badge>
        </IconButton>
      </Tooltip>
    </Stack>}
  </Stack>;
});

function RollBar({ notation, target, busy, onRoll, onClear, onTarget }: { notation: string; target: RollTarget; busy: boolean; onRoll: () => void; onClear: () => void; onTarget: (target: RollTarget) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); toggle.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open]);
  const Icon = targetIcons[target];
  return <Box component="div" ref={root} className="df-roll-bar df-slide-in" sx={{ position: "relative", display: "flex", alignItems: "stretch", gap: "5px", width: "100%" }}>
    <IconButton title="Очистить" aria-label="Очистить" size="small" onClick={onClear} sx={{ width: 42, borderRadius: "9px", border: "1px solid", borderColor: "divider" }}><ClearIcon /></IconButton>
    <Box component="div" sx={{ flex: 1, minWidth: 0, display: "flex", bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "9px", opacity: !notation.trim() || busy ? 0.65 : 1, transition: "opacity 120ms" }}>
      <Button color="inherit" disabled={busy || !notation.trim()} onClick={onRoll} sx={{ flex: 1, minWidth: 0, px: 1, py: 0.65, flexDirection: "column", alignItems: "flex-start", textTransform: "none", color: "inherit", borderRadius: "9px 0 0 9px" }}>
        <Stack direction="row" alignItems="center" gap={0.65} width="100%"><Typography fontSize={13} fontWeight={700}>{busy ? "Бросок…" : "Бросить"}</Typography><Icon sx={{ fontSize: 15 }} /><Typography noWrap fontSize={11}>{targetLabels[target]}</Typography></Stack>
        <Typography noWrap fontSize={11} sx={{ maxWidth: "100%" }}>{notation || "Выбери кубики"}</Typography>
      </Button>
      <IconButton ref={toggle} aria-label="Видимость броска" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)} color="inherit" size="small" sx={{ width: 35, borderRadius: "0 9px 9px 0", borderLeft: "1px solid rgba(0,0,0,.2)" }}><ArrowDropDownIcon sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 140ms" }} /></IconButton>
    </Box>
    {open && <Box component="div" role="menu" aria-label="Кто видит бросок" className="df-menu-in" sx={{ position: "absolute", right: 0, bottom: "calc(100% + 6px)", width: "min(226px, 100%)", p: 0.45, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", boxShadow: 8, borderRadius: "9px", zIndex: 5 }}>
      {(Object.keys(targetLabels) as RollTarget[]).map(value => { const OptionIcon = targetIcons[value]; return <Button key={value} role="menuitemradio" aria-checked={value === target} fullWidth color="inherit" onClick={() => { onTarget(value); setOpen(false); toggle.current?.focus(); }} sx={{ justifyContent: "flex-start", textTransform: "none", px: 0.8, py: 0.8, gap: 0.8, bgcolor: value === target ? "action.selected" : "transparent", borderRadius: "6px" }}><OptionIcon fontSize="small" /><Typography flex={1} textAlign="left" fontSize={13}>{targetLabels[value]}</Typography>{value === target && <CheckIcon color="primary" fontSize="small" />}</Button>; })}
    </Box>}
  </Box>;
}
