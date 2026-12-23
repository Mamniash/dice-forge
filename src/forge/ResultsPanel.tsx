import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryIcon from "@mui/icons-material/History";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { HistoryEntry, historyKey, readHistory, REPLAY_CHANNEL } from "./history";
import { submitRoll } from "./submitRoll";
import type { RollResponse } from "./bridge";
import { useFrameSize, useHostSize } from "./useHostSize";
import "./panelMotion.css";

const POPOVER_ID = getPluginId("results");
const SOURCE = getPluginId("result-reroll");
const FEED_WIDTH = 354;
const LAUNCHER_WIDTH = 116;
const DOCK_HEIGHT = 48;
const MAX_HISTORY_HEIGHT = 208;
const FULL_HEIGHT = DOCK_HEIGHT + MAX_HISTORY_HEIGHT;
const HISTORY_PAGE_SIZE = 24;
const setPopoverWidth = (width: number) => OBR.popover.setWidth(POPOVER_ID, width);
const setPopoverHeight = (height: number) => OBR.popover.setHeight(POPOVER_ID, height);

function readPreference(key: string) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    return { expanded: data.expanded !== false, cleared: Number(data.cleared) || 0 };
  } catch { return { expanded: true, cleared: 0 }; }
}

export function ResultsPanel() {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const [cleared, setCleared] = useState(0);
  const [seen, setSeen] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const storage = useRef("");
  const preference = useRef("");
  const list = useRef<HTMLDivElement>(null);
  const requestId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const recent = history.filter(entry => entry.timestamp > cleared).slice(0, 10);
  const entries = showAll ? history.slice(0, historyLimit) : recent;
  const displayed = expanded && (entries.length > 0 || showAll);
  const unseen = history.filter(entry => entry.timestamp > seen && entry.timestamp > cleared).length;
  const newest = history[0]?.timestamp ?? 0;
  const resize = useHostSize(setPopoverWidth, setPopoverHeight);
  const frame = useFrameSize();
  const ready = displayed && frame.width >= FEED_WIDTH - 8 && frame.height >= FULL_HEIGHT - 4;

  useEffect(() => {
    let disposed = false;
    function refresh() { if (storage.current) setHistory(readHistory(storage.current)); }
    void OBR.player.getId().then(id => {
      if (disposed) return;
      storage.current = historyKey(OBR.room.id, id);
      preference.current = `${storage.current}/panel`;
      const saved = readPreference(preference.current);
      setExpanded(saved.expanded); setCleared(saved.cleared);
      const initial = readHistory(storage.current);
      setHistory(initial); setSeen(initial[0]?.timestamp ?? 0); setLoaded(true);
    }).catch(console.error);
    function onStorage(event: StorageEvent) { if (event.key === storage.current) refresh(); }
    window.addEventListener("storage", onStorage);
    function done() { requestId.current = null; clearTimeout(timer.current); setBusy(false); }
    const offResult = OBR.broadcast.onMessage(`${SOURCE}/roll-result`, ({ data }) => {
      if ((data as RollResponse)?.rollId === requestId.current) done();
    });
    const offError = OBR.broadcast.onMessage(`${SOURCE}/roll-error`, ({ data }) => {
      const result = data as { rollId?: string; error?: string };
      if (result?.rollId === requestId.current) { setError(result.error || "Ошибка броска"); done(); }
    });
    return () => { disposed = true; window.removeEventListener("storage", onStorage); offResult(); offError(); clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    if (!loaded || !preference.current) return;
    try { localStorage.setItem(preference.current, JSON.stringify({ expanded, cleared })); } catch {}
  }, [expanded, cleared, loaded]);

  useEffect(() => {
    if (expanded) setSeen(newest);
  }, [expanded, newest]);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [newest, showAll, loaded]);

  useLayoutEffect(() => {
    if (displayed) { resize(FEED_WIDTH, FULL_HEIGHT); return; }
    const timerId = window.setTimeout(() => resize(LAUNCHER_WIDTH, DOCK_HEIGHT), frame.height > DOCK_HEIGHT ? 180 : 0);
    return () => clearTimeout(timerId);
  }, [displayed, resize]);

  function toggle() {
    if (!displayed) { setExpanded(true); if (!recent.length) setShowAll(true); }
    else { setExpanded(false); setSeen(newest); setError(""); }
  }

  const reroll = useCallback(async (entry: HistoryEntry) => {
    if (busy) return;
    setError(""); setBusy(true);
    const id = crypto.randomUUID(); requestId.current = id;
    try {
      const role = await submitRoll(id, entry.notation, entry.target, SOURCE);
      if (entry.target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); return; }
      if (requestId.current === id) timer.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }, [busy]);

  const replay = useCallback((entry: HistoryEntry) => {
    setError("");
    void OBR.broadcast.sendMessage(REPLAY_CHANNEL, { id: entry.id }, { destination: "LOCAL" }).catch(error => setError(String(error)));
  }, []);

  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 0, width: LAUNCHER_WIDTH, height: DOCK_HEIGHT }}>
    <Box component="div" className={`df-history-sheet ${ready ? "df-history-visible" : ""}`} aria-hidden={!ready}
      sx={{ position: "absolute", right: 0, bottom: DOCK_HEIGHT, width: FEED_WIDTH, height: MAX_HISTORY_HEIGHT, display: "flex", flexDirection: "column", gap: 0.6, px: 0.6 }}>
      <Box component="div" ref={list} data-testid="roll-feed" sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: 0.2, scrollbarGutter: "stable" }}>
        <Stack spacing={0.65} alignItems="flex-end" sx={{ minHeight: "100%", justifyContent: "flex-end", py: 0.25 }}>
          {showAll && history.length > historyLimit && <Button size="small" onClick={() => setHistoryLimit(limit => limit + HISTORY_PAGE_SIZE)}
            sx={{ alignSelf: "center", bgcolor: "background.paper", textTransform: "none" }}>Более ранние броски</Button>}
          {entries.length === 0 && <Typography color="text.secondary" textAlign="center" variant="body2" py={2}>Пока нет бросков</Typography>}
          {[...entries].reverse().map(entry => <ResultCard key={entry.id} entry={entry} newest={entry.id === entries[0]?.id} onReroll={reroll} onReplay={replay} busy={busy} />)}
        </Stack>
      </Box>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
      <Stack direction="row" gap={0.6} alignItems="center" justifyContent="flex-end">
        <Button size="small" color={showAll ? "primary" : "inherit"} startIcon={<HistoryIcon />} onClick={() => { setShowAll(value => !value); setHistoryLimit(HISTORY_PAGE_SIZE); }}
          sx={{ borderRadius: "8px", bgcolor: "background.paper", textTransform: "none" }}>{showAll ? "Недавние" : "Вся история"}</Button>
        <Button size="small" color="inherit" disabled={showAll || !recent.length} onClick={() => { setCleared(newest); setSeen(newest); setError(""); }}
          sx={{ borderRadius: "8px", bgcolor: "background.paper", textTransform: "none" }}>Очистить ленту</Button>
      </Stack>
    </Box>
    <Paper elevation={3} sx={{ position: "absolute", right: 0, bottom: 4, width: LAUNCHER_WIDTH - 5, border: "1px solid", borderColor: "divider", borderRadius: "10px", bgcolor: "background.paper" }}>
      <Button fullWidth color="inherit" size="small" onClick={toggle} aria-expanded={displayed} aria-label={displayed ? "Свернуть результаты" : "Открыть результаты"}
        sx={{ minHeight: 36, textTransform: "none", justifyContent: "space-between", px: 0.75, gap: 0.25 }}>
        <HistoryIcon color="primary" sx={{ fontSize: 17 }} />
        <Typography fontSize={12} fontWeight={650}>Броски</Typography>
        {unseen > 0 && <Box component="div" sx={{ position: "absolute", top: -5, right: -3, fontSize: 10, bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "7px", minWidth: 17, px: 0.35, textAlign: "center" }}>{unseen}</Box>}
        <ExpandLessIcon sx={{ fontSize: 18, transform: displayed ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
      </Button>
    </Paper>
  </Box>;
}

const ResultCard = memo(function ResultCard({ entry, newest, onReroll, onReplay, busy }: { entry: HistoryEntry; newest: boolean; onReroll: (entry: HistoryEntry) => void; onReplay: (entry: HistoryEntry) => void; busy: boolean }) {
  const [override, setOverride] = useState<boolean | undefined>();
  const expanded = override ?? newest;
  const color = entry.color && /^#[0-9a-f]{3,8}$/i.test(entry.color) ? entry.color : "primary.main";
  const scope = { everyone: "", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" }[entry.target];
  const timestamp = new Date(entry.timestamp).toLocaleTimeString("ru-RU");
  const singleGroup = entry.groups?.length === 1 && !/[*/(),]/.test(entry.notation) && !entry.notation.trim().startsWith("-");
  const extra = singleGroup ? entry.total - entry.groups![0].total : 0;
  const toggle = () => setOverride(!expanded);
  return <Paper elevation={2} className="df-result-card" sx={{ width: "100%", borderRadius: "8px", borderLeft: "3px solid", borderColor: color, py: 0.65, px: 0.8, bgcolor: "background.paper" }}>
    <Stack direction="row" gap={0.65} alignItems="center">
      <Box component="div" flex={1} minWidth={0}>
        <Stack direction="row" alignItems="center" spacing={0.45}>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Скрытый бросок" sx={{ fontSize: 12, color: "text.secondary" }} />}
          <Typography fontSize={11} color={color} fontWeight={650} noWrap>{entry.name}</Typography>
          <Typography color="text.secondary" fontSize={10} noWrap>{scope || timestamp}</Typography>
        </Stack>
        <Typography fontSize={12} fontWeight={650} noWrap>{entry.notation}</Typography>
      </Box>
      <Typography fontSize={23} fontWeight={800} color="primary.main" sx={{ fontVariantNumeric: "tabular-nums" }}>{entry.total}</Typography>
      <Stack direction="row" spacing={0.1}>
        <Tooltip title="Повторить бросок" enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener><span>
          <IconButton size="small" aria-label="Повторить бросок" disabled={busy} onClick={() => onReroll(entry)}><RefreshIcon sx={{ fontSize: 17 }} /></IconButton>
        </span></Tooltip>
        <Tooltip title="Просмотреть прежний бросок" enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener><span>
          <IconButton size="small" aria-label="Просмотреть прежний бросок" disabled={busy || !entry.replay} onClick={() => onReplay(entry)}><PlayCircleOutlineIcon sx={{ fontSize: 17 }} /></IconButton>
        </span></Tooltip>
        <Tooltip title={expanded ? "Свернуть карточку" : "Развернуть карточку"} enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener>
          <IconButton size="small" aria-label={expanded ? "Свернуть карточку" : "Развернуть карточку"} aria-expanded={expanded} onClick={toggle}>
            <ExpandMoreIcon sx={{ fontSize: 18, transform: expanded ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
          </IconButton>
        </Tooltip>
      </Stack>
    </Stack>
    <Box component="div" className={`df-card-details ${expanded ? "df-card-details-open" : ""}`} aria-hidden={!expanded}>
      <Box component="div" sx={{ minHeight: 0, overflow: "hidden" }}>
        <Box component="div" sx={{ pt: 0.6, pb: 0.15 }}>
          {entry.groups?.length ? <Stack spacing={0.35}>
            {entry.groups.map((group, index) => <Stack key={index} direction="row" spacing={0.35} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="caption" color="text.secondary" fontSize={11}>{group.label ? `${group.label} · ` : ""}{group.type}</Typography>
              {group.values.map(([value, kept], position) => <Box component="span" key={position} sx={{ minWidth: 22, height: 22, px: 0.35,
                display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "5px", fontSize: 12, fontWeight: 700,
                bgcolor: "action.selected", opacity: kept ? 1 : 0.45, textDecoration: kept ? "none" : "line-through",
                color: kept && group.type === "d20" && value === 20 ? "success.main" : kept && group.type === "d20" && value === 1 ? "error.main" : "text.primary" }}>{value}</Box>)}
              {singleGroup && extra !== 0 && <Typography component="span" fontSize={12} fontWeight={600}>{extra > 0 ? `+ ${extra}` : `− ${Math.abs(extra)}`}</Typography>}
            </Stack>)}
          </Stack> : <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{entry.summary}</Typography>}
          {entry.groups?.length && !singleGroup ? <Typography display="block" variant="caption" sx={{ overflowWrap: "anywhere", mt: 0.65, fontSize: 11, color: "text.secondary", whiteSpace: "pre-wrap" }}>{entry.summary.replace(/ \| /g, "\n")}</Typography> : null}
        </Box>
      </Box>
    </Box>
  </Paper>;
});
