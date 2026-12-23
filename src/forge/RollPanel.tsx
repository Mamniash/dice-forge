import OBR from "@owlbear-rodeo/sdk";
import { Alert, Badge, Box, Button, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import RemoveIcon from "@mui/icons-material/Remove";
import AddIcon from "@mui/icons-material/Add";
import ClearIcon from "@mui/icons-material/Clear";
import StyleOutlinedIcon from "@mui/icons-material/StyleOutlined";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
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
import { DicePreview } from "../previews/DicePreview";
import { SIDES, Sides, Selection, Pool, emptySelection, poolNotation, updateSelection } from "./quickRoll";
import { MANUAL_SOURCE, submitRoll } from "./submitRoll";
import { PRESET_MODAL, warmPresetPreviews } from "./PresetPanel";
import { useFrameSize, useHostSize } from "./useHostSize";
import "./panelMotion.css";

const TARGET_KEY = "com.mamniash.dice-forge/target";
export const targetLabels: Record<RollTarget, string> = { everyone: "Все", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" };
const targetIcons = { everyone: GroupsOutlinedIcon, self: PersonOutlineIcon, dm: SecurityOutlinedIcon, gm_only: VisibilityOffOutlinedIcon };
const setActionWidth = (width: number) => OBR.action.setWidth(width);
const setActionHeight = (height: number) => OBR.action.setHeight(height);
const WIDE = 308;
const NARROW = 72;
const PANEL_HEIGHT = 490;

function readTarget(): RollTarget {
  try { const value = localStorage.getItem(TARGET_KEY); return value && value in targetLabels ? value as RollTarget : "everyone"; }
  catch { return "everyone"; }
}

export function RollPanel() {
  const [pool, setPool] = useState<Pool>({});
  const [target, setTarget] = useState<RollTarget>(readTarget);
  const [style, setStyle] = useState<DiceStyle>(selectedStyle);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>();
  const notation = poolNotation(pool);
  const expanded = Boolean(notation) || Boolean(error);
  const { width } = useFrameSize();
  const wide = width >= WIDE - 8;
  const resize = useHostSize(setActionWidth, setActionHeight);

  useLayoutEffect(() => {
    resize(expanded ? WIDE : NARROW, PANEL_HEIGHT);
  }, [expanded, resize]);

  useEffect(() => {
    warmPresetPreviews();
    function onStorage(event: StorageEvent) { if (event.key === STYLE_KEY) setStyle(selectedStyle()); }
    window.addEventListener("storage", onStorage);
    function done() { requestId.current = null; clearTimeout(timeout.current); setBusy(false); }
    const offResult = OBR.broadcast.onMessage(`${MANUAL_SOURCE}/roll-result`, ({ data }) => {
      const response = data as RollResponse;
      if (response?.rollId === requestId.current) done();
    });
    const offError = OBR.broadcast.onMessage(`${MANUAL_SOURCE}/roll-error`, ({ data }) => {
      const response = data as { rollId?: string; error?: string };
      if (response?.rollId !== requestId.current) return;
      setError(response.error || "Ошибка броска"); done();
    });
    return () => { offResult(); offError(); clearTimeout(timeout.current); window.removeEventListener("storage", onStorage); };
  }, []);

  function openPresets() {
    void OBR.modal.open({ id: PRESET_MODAL, url: "/?view=presets", width: 510, height: 330 }).catch(error => setError(String(error)));
  }
  function changeTarget(value: RollTarget) {
    setTarget(value);
    try { localStorage.setItem(TARGET_KEY, value); } catch {}
  }
  const changeDie = useCallback((sides: Sides, change: Partial<Selection>) => {
    setPool(previous => updateSelection(previous, sides, change)); setError("");
  }, []);
  function clear() { setPool({}); setError(""); }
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
  return <Box component="main" sx={{ width: "100%", height: "100vh", overflowY: "auto", px: 0.75, py: 0.75 }}>
    <Stack spacing={0.75} className="df-roll-panel" sx={{ width: "100%" }}>
      <Stack spacing={0.65} aria-label="Выбор кубиков">
        {SIDES.map(sides => <DieRow key={sides} sides={sides} style={style} selected={pool[sides] || emptySelection} wide={wide && expanded} onChange={changeDie} />)}
      </Stack>
      <Stack direction="row" gap={0.6} alignItems="stretch" sx={{ minHeight: 47 }}>
        <Tooltip title="Наборы кубиков" enterDelay={400} disableInteractive disableFocusListener>
          <IconButton aria-label="Наборы кубиков" onClick={openPresets}
            sx={{ width: 54, flexShrink: 0, border: "1px solid", borderColor: "divider", borderRadius: "11px", color: "primary.main", bgcolor: "background.paper" }}>
            <StyleOutlinedIcon />
          </IconButton>
        </Tooltip>
        {expanded && wide && <RollBar notation={notation} target={target} onTarget={changeTarget} onClear={clear} onRoll={() => void roll()} busy={busy} />}
      </Stack>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Stack>
  </Box>;
}

const DieRow = memo(function DieRow({ sides, style, selected, wide, onChange }: { sides: Sides; style: DiceStyle; selected: Selection; wide: boolean; onChange: (sides: Sides, selection: Partial<Selection>) => void }) {
  const die = `D${sides}` as DiceType;
  const active = selected.count > 0;
  const control = { width: 30, height: 34, minWidth: 0, borderRadius: "7px" };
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
        <Badge badgeContent={selected.count + selected.extra} color="primary" overlap="circular"><DicePreview diceType={die} diceStyle={style} size="medium" /></Badge>
        <Typography fontSize={10} lineHeight={1.1} fontWeight={600}>d{sides}</Typography>
      </Button>
    </Tooltip>
    {active && wide && <Stack direction="row" alignItems="center" justifyContent="space-evenly" flex={1} alignSelf="stretch" minWidth={0} className="df-slide-in" sx={{ pr: 0.35 }}>
      <Stack direction="row" gap={0.35} alignItems="center" sx={{ p: 0.35, borderRadius: "9px", bgcolor: "background.paper" }}>
        <Tooltip title="Преимущество" enterDelay={400} disableInteractive disableFocusListener>
          <IconButton aria-label={`Преимущество d${sides}`} aria-pressed={selected.keep === "high"}
            sx={{ ...control, color: selected.keep === "high" ? "success.main" : "text.secondary", bgcolor: selected.keep === "high" ? "action.selected" : "transparent" }}
            onClick={() => keep("high")} onContextMenu={event => { event.preventDefault(); keep("low"); }}>
            <Badge color="success" badgeContent={selected.keep === "high" ? selected.extra : 0}><KeyboardArrowUpIcon /></Badge>
          </IconButton>
        </Tooltip>
        <Tooltip title="Помеха" enterDelay={400} disableInteractive disableFocusListener>
          <IconButton aria-label={`Помеха d${sides}`} aria-pressed={selected.keep === "low"}
            sx={{ ...control, color: selected.keep === "low" ? "error.main" : "text.secondary", bgcolor: selected.keep === "low" ? "action.selected" : "transparent" }}
            onClick={() => keep("low")} onContextMenu={event => { event.preventDefault(); keep("high"); }}>
            <Badge color="error" badgeContent={selected.keep === "low" ? selected.extra : 0}><KeyboardArrowDownIcon /></Badge>
          </IconButton>
        </Tooltip>
      </Stack>
      <Stack direction="row" alignItems="center" sx={{ p: 0.35, borderRadius: "9px", bgcolor: "background.paper", flexShrink: 0 }}>
        <Tooltip title="Уменьшить бонус" enterDelay={400} disableInteractive disableFocusListener>
          <IconButton aria-label={`Уменьшить бонус d${sides}`} size="small" sx={control} onClick={() => change({ bonus: selected.bonus - 1 })}><RemoveIcon fontSize="small" /></IconButton>
        </Tooltip>
        <Typography width={28} textAlign="center" fontSize={13} fontWeight={650} sx={{ fontVariantNumeric: "tabular-nums", color: selected.bonus > 0 ? "success.main" : selected.bonus < 0 ? "error.main" : "text.secondary" }}>{selected.bonus > 0 ? "+" : ""}{selected.bonus}</Typography>
        <Tooltip title="Увеличить бонус" enterDelay={400} disableInteractive disableFocusListener>
          <IconButton aria-label={`Увеличить бонус d${sides}`} size="small" sx={control} onClick={() => change({ bonus: selected.bonus + 1 })}><AddIcon fontSize="small" /></IconButton>
        </Tooltip>
      </Stack>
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
  return <Box component="div" ref={root} className="df-roll-bar df-slide-in" sx={{ position: "relative", display: "flex", alignItems: "stretch", gap: "5px", flex: 1, minWidth: 0 }}>
    <IconButton title="Очистить" aria-label="Очистить" size="small" onClick={onClear} sx={{ width: 34, flexShrink: 0, borderRadius: "9px", border: "1px solid", borderColor: "divider" }}><ClearIcon /></IconButton>
    <Box component="div" sx={{ flex: 1, minWidth: 0, display: "flex", bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "9px", opacity: !notation.trim() || busy ? 0.65 : 1, transition: "opacity 120ms" }}>
      <Button color="inherit" disabled={busy || !notation.trim()} onClick={onRoll} sx={{ flex: 1, minWidth: 0, px: 1, py: 0.65, flexDirection: "column", alignItems: "flex-start", textTransform: "none", color: "inherit", borderRadius: "9px 0 0 9px" }}>
        <Stack direction="row" alignItems="center" gap={0.65} width="100%"><Typography fontSize={13} fontWeight={700}>{busy ? "Бросок…" : "Бросить"}</Typography><Icon sx={{ fontSize: 15 }} /><Typography noWrap fontSize={11}>{targetLabels[target]}</Typography></Stack>
        <Typography noWrap fontSize={11} sx={{ maxWidth: "100%" }}>{notation || "Выбери кубики"}</Typography>
      </Button>
      <IconButton ref={toggle} aria-label="Видимость броска" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)} color="inherit" size="small" sx={{ width: 32, flexShrink: 0, borderRadius: "0 9px 9px 0", borderLeft: "1px solid rgba(0,0,0,.2)" }}><ArrowDropDownIcon sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 140ms" }} /></IconButton>
    </Box>
    {open && <Box component="div" role="menu" aria-label="Кто видит бросок" className="df-menu-in" sx={{ position: "absolute", right: 0, bottom: "calc(100% + 6px)", width: "min(226px, 100%)", p: 0.45, bgcolor: "background.paper", border: "1px solid", borderColor: "divider", boxShadow: 8, borderRadius: "9px", zIndex: 5 }}>
      {(Object.keys(targetLabels) as RollTarget[]).map(value => { const OptionIcon = targetIcons[value]; return <Button key={value} role="menuitemradio" aria-checked={value === target} fullWidth color="inherit" onClick={() => { onTarget(value); setOpen(false); toggle.current?.focus(); }} sx={{ justifyContent: "flex-start", textTransform: "none", px: 0.8, py: 0.8, gap: 0.8, bgcolor: value === target ? "action.selected" : "transparent", borderRadius: "6px" }}><OptionIcon fontSize="small" /><Typography flex={1} textAlign="left" fontSize={13}>{targetLabels[value]}</Typography>{value === target && <CheckIcon color="primary" fontSize="small" />}</Button>; })}
    </Box>}
  </Box>;
}
