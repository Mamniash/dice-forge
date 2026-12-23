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

export const HISTORY_POPOVER_ID = getPluginId("results");
export const DOCK_POPOVER_ID = getPluginId("history-dock");
export const FEED_WIDTH = 378;
export const DOCK_WIDTH = 76;
export const DOCK_HEIGHT = 48;
const FEED_HEIGHT = 430;
const SOURCE = getPluginId("result-reroll");
const HISTORY_PAGE_SIZE = 24;
const setPopoverWidth = (width: number) => OBR.popover.setWidth(HISTORY_POPOVER_ID, width);
const setPopoverHeight = (height: number) => OBR.popover.setHeight(HISTORY_POPOVER_ID, height);

type HistoryPreference = { expanded: boolean; cleared: number; clearedIds?: string[]; seen: number; showAll: boolean };
const defaultPreference: HistoryPreference = { expanded: false, cleared: 0, seen: 0, showAll: false };

function readPreference(key: string): HistoryPreference {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    return { expanded: data.expanded === true, cleared: Number(data.cleared) || 0,
      seen: Number(data.seen) || 0, showAll: data.showAll === true,
      clearedIds: Array.isArray(data.clearedIds) ? data.clearedIds.filter((id: unknown) => typeof id === "string") : undefined };
  } catch { return defaultPreference; }
}

function isRecent(entry: HistoryEntry, preference: HistoryPreference): boolean {
  return preference.clearedIds ? !preference.clearedIds.includes(entry.id) : entry.timestamp > preference.cleared;
}

function useHistoryView() {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [preference, setPreference] = useState(defaultPreference);
  const keys = useRef({ history: "", preference: "" });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let disposed = false;
    function refresh() {
      if (!keys.current.history) return;
      setHistory(readHistory(keys.current.history));
      setPreference(readPreference(keys.current.preference));
    }
    void OBR.player.getId().then(id => {
      if (disposed) return;
      const key = historyKey(OBR.room.id, id);
      keys.current = { history: key, preference: `${key}/panel` };
      refresh();
      setLoaded(true);
    }).catch(console.error);
    function onStorage(event: StorageEvent) {
      if (event.key === keys.current.history) setHistory(readHistory(keys.current.history));
      else if (event.key === keys.current.preference) setPreference(readPreference(keys.current.preference));
    }
    window.addEventListener("storage", onStorage);
    return () => { disposed = true; window.removeEventListener("storage", onStorage); };
  }, []);

  const updatePreference = useCallback((change: Partial<HistoryPreference>) => {
    if (!keys.current.preference) return;
    const updated = { ...readPreference(keys.current.preference), ...change };
    try { localStorage.setItem(keys.current.preference, JSON.stringify(updated)); } catch {}
    setPreference(updated);
  }, []);

  return { history, preference, updatePreference, loaded };
}

export function HistoryDock() {
  const { history, preference, updatePreference, loaded } = useHistoryView();
  const newest = history[0]?.timestamp ?? 0;
  const unseen = history.filter(entry => entry.timestamp > preference.seen && isRecent(entry, preference)).length;
  useEffect(() => {
    if (loaded && preference.expanded && newest > preference.seen) updatePreference({ seen: newest });
  }, [loaded, preference.expanded, preference.seen, newest, updatePreference]);
  const toggle = () => updatePreference({ expanded: !preference.expanded, seen: newest });
  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 4, width: DOCK_WIDTH }}>
    <Paper elevation={3} sx={{ border: "1px solid", borderColor: "divider", borderRadius: "10px", bgcolor: "background.paper" }}>
      <Button fullWidth color="inherit" size="small" disabled={!loaded} onClick={toggle} aria-expanded={preference.expanded}
        aria-label={preference.expanded ? "Свернуть историю" : "Открыть историю"}
        sx={{ minHeight: 36, textTransform: "none", justifyContent: "center", px: 0.4, gap: 0.25 }}>
        <Typography fontSize={12} fontWeight={650}>История</Typography>
        {unseen > 0 && <Box component="div" sx={{ position: "absolute", top: -5, right: -3, fontSize: 10, bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "7px", minWidth: 17, px: 0.35, textAlign: "center" }}>{unseen}</Box>}
        <ExpandLessIcon sx={{ fontSize: 15, transform: preference.expanded ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
      </Button>
    </Paper>
  </Box>;
}

export function ResultsPanel() {
  const { history, preference, updatePreference, loaded } = useHistoryView();
  const { expanded, showAll, cleared } = preference;
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const requestId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const recent = history.filter(entry => isRecent(entry, preference)).slice(0, 10);
  const entries = showAll ? history.slice(0, historyLimit) : recent;
  const newest = history[0]?.timestamp ?? 0;
  const resize = useHostSize(setPopoverWidth, setPopoverHeight);
  const frame = useFrameSize();
  const [feedHeight, setFeedHeight] = useState(FEED_HEIGHT);
  const ready = loaded && expanded && frame.height >= feedHeight - 4;

  useEffect(() => {
    void OBR.viewport.getHeight().then(height => {
      if (Number.isFinite(height) && height > 0) setFeedHeight(Math.min(FEED_HEIGHT, Math.max(180, height - 90)));
    }).catch(() => {});
    function done() { requestId.current = null; clearTimeout(timer.current); setBusy(false); }
    const offResult = OBR.broadcast.onMessage(`${SOURCE}/roll-result`, ({ data }) => {
      if ((data as RollResponse)?.rollId === requestId.current) done();
    });
    const offError = OBR.broadcast.onMessage(`${SOURCE}/roll-error`, ({ data }) => {
      const result = data as { rollId?: string; error?: string };
      if (result?.rollId === requestId.current) { setError(result.error || "Ошибка броска"); done(); }
    });
    return () => { offResult(); offError(); clearTimeout(timer.current); };
  }, []);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [newest, showAll, loaded, cleared]);

  useLayoutEffect(() => {
    if (loaded && expanded) { resize(FEED_WIDTH, feedHeight); return; }
    const timerId = window.setTimeout(() => resize(FEED_WIDTH, 1), frame.height > 4 ? 180 : 0);
    return () => clearTimeout(timerId);
  }, [loaded, expanded, feedHeight, resize]);

  function clearFeed() {
    updatePreference({ cleared: Date.now(), clearedIds: history.map(entry => entry.id), seen: newest, showAll: false });
    setError("");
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

  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 0, width: FEED_WIDTH, height: feedHeight }}>
    <Box component="div" className={`df-history-sheet ${ready ? "df-history-visible" : ""}`} aria-hidden={!ready}
      sx={{ height: "100%", display: "flex", flexDirection: "column", gap: 0.85, px: 0.65, pb: 0.65 }}>
      <Box component="div" ref={list} data-testid="roll-feed" sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: 0.2, scrollbarGutter: "stable" }}>
        <Stack spacing={0.75} alignItems="stretch" sx={{ minHeight: "100%", justifyContent: "flex-end", py: 0.25 }}>
          {showAll && history.length > historyLimit && <Button size="small" onClick={() => setHistoryLimit(limit => limit + HISTORY_PAGE_SIZE)}
            sx={{ alignSelf: "center", bgcolor: "background.paper", textTransform: "none" }}>Более ранние записи</Button>}
          {entries.length === 0 && <Paper elevation={2} sx={{ alignSelf: "flex-end", px: 1.5, py: 1, borderRadius: "9px" }}>
            <Typography color="text.secondary" textAlign="center" variant="body2">{cleared && !showAll ? "Лента очищена" : "Пока нет записей"}</Typography>
          </Paper>}
          {[...entries].reverse().map(entry => <ResultCard key={entry.id} entry={entry} newest={entry.id === entries[0]?.id} onReroll={reroll} onReplay={replay} busy={busy} />)}
        </Stack>
      </Box>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
      <Stack direction="row" gap={0.6} alignItems="center" justifyContent="flex-end" sx={{ pr: 1, flexShrink: 0 }}>
        <Paper elevation={2} sx={{ borderRadius: "8px" }}><Button size="small" color={showAll ? "primary" : "inherit"} startIcon={<HistoryIcon />} onClick={() => { updatePreference({ showAll: !showAll }); setHistoryLimit(HISTORY_PAGE_SIZE); }}
          sx={{ borderRadius: "8px", minHeight: 34, textTransform: "none", px: 1.2 }}>{showAll ? "Недавние" : "Все записи"}</Button></Paper>
        <Paper elevation={2} sx={{ borderRadius: "8px" }}><Button size="small" color="inherit" disabled={!entries.length} onClick={clearFeed}
          sx={{ borderRadius: "8px", minHeight: 34, textTransform: "none", px: 1.2 }}>Очистить ленту</Button></Paper>
      </Stack>
    </Box>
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
  const compactValues = entry.groups?.map(group => `[${group.values.map(([value, kept]) => kept ? value : `(${value})`).join(", ")}]`).join(" ");
  return <Paper elevation={2} className="df-result-card" sx={{ width: "100%", borderRadius: "8px", borderLeft: "3px solid", borderColor: color, py: 0.65, px: 0.8, bgcolor: "background.paper" }}>
    <Stack direction="row" gap={0.65} alignItems="center">
      <Box component="div" flex={1} minWidth={0}>
        <Stack direction="row" alignItems="center" spacing={0.45}>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Скрытый бросок" sx={{ fontSize: 12, color: "text.secondary" }} />}
          <Typography fontSize={11} color={color} fontWeight={650} noWrap>{entry.name}</Typography>
          <Typography color="text.secondary" fontSize={10} noWrap>{scope || timestamp}</Typography>
        </Stack>
        <Typography fontSize={12} fontWeight={650} noWrap title={`${entry.notation} ${compactValues || ""}`}>{entry.notation}{!expanded && compactValues && <Typography component="span" color="text.secondary" fontSize={11} fontWeight={500}> · {compactValues}</Typography>}</Typography>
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
