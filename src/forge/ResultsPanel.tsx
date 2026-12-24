import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { lighten } from "@mui/material/styles";
import SimpleBar from "simplebar-react";
import "simplebar-react/dist/simplebar.min.css";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { HistoryEntry, historyKey, readHistory, REPLAY_CHANNEL } from "./history";
import { submitRoll } from "./submitRoll";
import type { RollResponse } from "./bridge";
import { useFrameSize } from "./useHostSize";
import { confirmTrial } from "./trial";
import { CombatResultCard } from "./CombatResultCard";
import "./panelMotion.css";

export const HISTORY_POPOVER_ID = getPluginId("results");
export const FEED_WIDTH = 348;
export const DOCK_WIDTH = 112;
export const DOCK_FRAME_WIDTH = 160;
export const DOCK_HEIGHT = 48;
// The result list has 2 px of bottom padding; this leaves a matching gap above and below the dock.
const FEED_OFFSET = 42;
const FEED_HEIGHT = 264;
const COMBAT_FEED_WIDTH = 424;
const COMBAT_FEED_HEIGHT = 448;
const HISTORY_PAGE_SIZE = 24;
const SOURCE = getPluginId("result-reroll");
const HISTORY_TRANSITION_MS = 180;

/** A collapsed feed must have no host iframe: a transparent popover can intercept room input. */
function useHistoryPopover(loaded: boolean, expanded: boolean, combat: boolean) {
  const desired = useRef({ expanded: false, combat: false });
  const opened = useRef<{ width: number; height: number } | null>();
  const operations = useRef(Promise.resolve());
  useEffect(() => {
    if (!loaded) return;
    desired.current = { expanded, combat };
    const current = () => desired.current.expanded === expanded && desired.current.combat === combat;
    function sync() {
      operations.current = operations.current.catch(console.warn).then(async () => {
        if (!current()) return;
        if (expanded) {
          const viewport = await OBR.viewport.getHeight().catch(() => 0);
          if (!current()) return;
          const limit = combat ? COMBAT_FEED_HEIGHT : FEED_HEIGHT;
          const width = combat ? COMBAT_FEED_WIDTH : FEED_WIDTH;
          const height = (Number.isFinite(viewport) && viewport > 0 ? Math.min(limit, Math.max(120, viewport - 90)) : limit) + FEED_OFFSET;
          if (!opened.current) {
            await OBR.popover.open({ id: HISTORY_POPOVER_ID, url: "/results.html", width, height,
              anchorElementId: "grid-button", anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
              transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" }, disableClickAway: true, hidePaper: true, marginThreshold: 12 });
          } else {
            if (opened.current.width !== width) await OBR.popover.setWidth(HISTORY_POPOVER_ID, width);
            if (opened.current.height !== height) await OBR.popover.setHeight(HISTORY_POPOVER_ID, height);
          }
          opened.current = { width, height };
        } else if (opened.current !== null) {
          if (opened.current || await OBR.popover.getWidth(HISTORY_POPOVER_ID) !== undefined) await OBR.popover.close(HISTORY_POPOVER_ID);
          opened.current = null;
        }
      }).catch(console.warn);
    }
    if (expanded) sync();
    else {
      const timer = window.setTimeout(sync, HISTORY_TRANSITION_MS);
      return () => window.clearTimeout(timer);
    }
  }, [loaded, expanded, combat]);
}

type HistoryPreference = { expanded: boolean; cleared: number; clearedIds?: string[]; seen: number; autoOpen: boolean };
const defaultPreference: HistoryPreference = { expanded: false, cleared: 0, seen: 0, autoOpen: true };

function readPreference(key: string): HistoryPreference {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    return { expanded: data.expanded === true, cleared: Number(data.cleared) || 0,
      seen: Number(data.seen) || 0, autoOpen: data.autoOpen === true || data.expanded === undefined,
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
  const [gm, setGM] = useState(false);

  useEffect(() => {
    let disposed = false;
    function refresh() {
      if (!keys.current.history) return;
      setHistory(readHistory(keys.current.history));
      setPreference(readPreference(keys.current.preference));
    }
    void Promise.all([OBR.player.getId(), OBR.player.getRole()]).then(([id, role]) => {
      setGM(role === "GM");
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

  return { history, preference, updatePreference, loaded, gm, refresh: () => setHistory(readHistory(keys.current.history)) };
}

export function HistoryDock() {
  const view = useHistoryView();
  const { history, preference, updatePreference, loaded } = view;
  const { expanded } = preference;
  const entries = history.filter(entry => isRecent(entry, preference));
  const newest = history[0]?.timestamp ?? 0;
  useHistoryPopover(loaded, expanded, entries.some(entry => Boolean(entry.combat || entry.actionTarget)));

  useEffect(() => {
    if (loaded && preference.autoOpen && entries.length && !expanded) {
      updatePreference({ expanded: true, autoOpen: false, seen: newest });
    }
  }, [loaded, preference.autoOpen, entries.length, expanded, newest, updatePreference]);

  useEffect(() => {
    if (loaded && expanded && newest > preference.seen) updatePreference({ seen: newest });
  }, [loaded, expanded, newest, preference.seen, updatePreference]);

  return <HistoryDockControls {...view} />;
}

function HistoryDockControls({ history, preference, updatePreference, loaded }: ReturnType<typeof useHistoryView>) {
  const { expanded } = preference;
  const displayed = loaded && expanded;
  const entries = history.filter(entry => isRecent(entry, preference));
  const newest = history[0]?.timestamp ?? 0;
  const unseen = entries.filter(entry => entry.timestamp > preference.seen).length;

  function toggle() {
    updatePreference({ expanded: !expanded, seen: newest, autoOpen: false });
  }

  function clearFeed() {
    updatePreference({ cleared: Date.now(), clearedIds: history.map(entry => entry.id), seen: newest, expanded: false, autoOpen: true });
  }

  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 0, width: DOCK_FRAME_WIDTH, height: DOCK_HEIGHT }}>
    <Stack direction="row" gap={0.65} sx={{ position: "absolute", right: 0, bottom: 4, width: "max-content", justifyContent: "flex-end" }}>
      <Paper elevation={1} className={`df-dock-clear ${displayed ? "df-dock-clear-visible" : ""}`} aria-hidden={!displayed}
        sx={{ borderRadius: "999px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none" }}>
        <Tooltip title="Очистить историю и свернуть" enterDelay={350} disableInteractive disableFocusListener><span>
          <IconButton aria-label="Очистить историю" disabled={!displayed || !entries.length} onClick={clearFeed} size="small" sx={{ width: 43, height: 36, borderRadius: "999px" }}><DeleteOutlineIcon /></IconButton>
        </span></Tooltip>
      </Paper>
      <Paper elevation={1} sx={{ borderRadius: "999px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none", width: DOCK_WIDTH - 3 }}>
        <Button fullWidth color="inherit" size="small" disabled={!loaded} onClick={toggle} aria-expanded={displayed}
          aria-label={displayed ? "Свернуть историю" : "Открыть историю"}
          sx={{ minHeight: 36, textTransform: "none", justifyContent: "space-between", px: 0.85, gap: 0.45, borderRadius: "999px" }}>
          <Typography fontSize={12} fontWeight={650} sx={{ flex: 1, textAlign: "center" }}>История</Typography>
          {unseen > 0 && <Box component="div" sx={{ position: "absolute", top: -4, right: -2, fontSize: 10, bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "7px", minWidth: 17, px: 0.35, textAlign: "center" }}>{unseen}</Box>}
          <ExpandLessIcon sx={{ fontSize: 17, transform: displayed ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
        </Button>
      </Paper>
    </Stack>
  </Box>;
}

export function ResultsPanel() {
  const view = useHistoryView();
  const { history, preference, loaded } = view;
  const { expanded, cleared } = preference;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const requestId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const allEntries = history.filter(entry => isRecent(entry, preference));
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const entries = allEntries.slice(0, historyLimit);
  const beforePrepend = useRef<{ height: number; top: number }>();
  const newestId = entries[0]?.id;
  const newestCombat = entries[0]?.combat?.kind;
  const frame = useFrameSize();
  const feedHeight = Math.max(0, frame.height - FEED_OFFSET);
  const displayed = loaded && expanded;
  const ready = displayed && frame.width >= FEED_WIDTH - 8 && feedHeight > 0;
  const lastId = useRef<string>();
  const initialized = useRef(false);
  const [arriving, setArriving] = useState<string>();

  useEffect(() => {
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

  useEffect(() => {
    if (!expanded) setError("");
  }, [expanded]);

  useLayoutEffect(() => {
    if (!loaded) return;
    if (initialized.current && newestId && lastId.current !== newestId) setArriving(newestId);
    initialized.current = true;
    lastId.current = newestId;
  }, [loaded, newestId]);

  useLayoutEffect(() => {
    if (!displayed) return;
    const element = list.current;
    if (!element) return;
    let animation = 0;
    const started = performance.now();
    // Anchor the latest result at the bottom while the preceding card shrinks.
    const follow = () => {
      element.scrollTop = element.scrollHeight;
      if (performance.now() - started < 300) animation = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(animation);
  }, [displayed, newestId, newestCombat, cleared, frame.height, frame.width]);

  function loadOlder() {
    const element = list.current;
    if (!element || element.scrollTop > 30 || entries.length >= allEntries.length || beforePrepend.current) return;
    beforePrepend.current = { height: element.scrollHeight, top: element.scrollTop };
    setHistoryLimit(limit => limit + HISTORY_PAGE_SIZE);
  }

  useLayoutEffect(() => {
    const element = list.current;
    const previous = beforePrepend.current;
    if (element && previous) element.scrollTop = previous.top + element.scrollHeight - previous.height;
    beforePrepend.current = undefined;
  }, [historyLimit]);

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

  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 0, width: "100%", height: FEED_OFFSET }}>
    <Box component="div" className={`df-history-sheet ${ready ? "df-history-visible" : ""}`} aria-hidden={!ready}
      sx={{ position: "absolute", right: 0, bottom: FEED_OFFSET, width: "100%", height: feedHeight, display: "flex", flexDirection: "column", pl: "23px" }}>
      <SimpleBar className="df-history-scroll" autoHide={false} style={{ flex: 1, minHeight: 0, height: "100%" }}
        scrollableNodeProps={{ ref: list, onScroll: loadOlder, "data-testid": "roll-feed", style: { overflowAnchor: "none" } }}>
        <Stack alignItems="flex-end" sx={{ gap: "6px", flex: 1, justifyContent: "flex-end", py: "2px" }}>
          {entries.length === 0 && <Paper elevation={1} sx={{ alignSelf: "flex-end", px: 1.5, py: 1, borderRadius: "8px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none" }}>
            <Typography color="text.secondary" textAlign="center" variant="body2">{cleared ? "История очищена" : "Пока нет записей"}</Typography>
          </Paper>}
          {[...entries].reverse().map(entry => entry.actionTarget ? <ActionCard key={entry.id} entry={entry} gm={view.gm} refresh={view.refresh} /> : entry.combat ? <CombatResultCard key={entry.id} entry={entry} arriving={entry.id === arriving && entry.id === newestId} onReplay={replay} busy={busy} /> :
            <ResultCard key={entry.id} entry={entry} newest={entry.id === newestId} arriving={entry.id === arriving && entry.id === newestId} onReroll={reroll} onReplay={replay} busy={busy} />)}
        </Stack>
      </SimpleBar>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Box>
    {/* The feed iframe is above the dock in Owlbear; its identically positioned controls
        remain clickable until the feed closes. */}
    {loaded && <HistoryDockControls {...view} />}
  </Box>;
}

const ResultCard = memo(function ResultCard({ entry, newest, arriving, onReroll, onReplay, busy }: { entry: HistoryEntry; newest: boolean; arriving: boolean; onReroll: (entry: HistoryEntry) => void; onReplay: (entry: HistoryEntry) => void; busy: boolean }) {
  const [override, setOverride] = useState<boolean | undefined>();
  const expanded = override ?? newest;
  const featured = newest || expanded;
  const color = entry.color && /^#[0-9a-f]{3,8}$/i.test(entry.color) ? entry.color : "primary.main";
  const scope = { everyone: "", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" }[entry.target];
  const timestamp = new Date(entry.timestamp).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const singleGroup = entry.groups?.length === 1 && !/[*/(),]/.test(entry.notation) && !entry.notation.trim().startsWith("-");
  const extra = singleGroup ? entry.total - entry.groups![0].total : 0;
  const toggle = () => setOverride(!expanded);

  return <Paper elevation={featured ? 4 : 2}
    className={`df-result-card ${featured ? "df-card-featured" : "df-card-compact"} ${arriving ? "df-card-arriving" : ""}`}
    data-testid="result-card" data-current={newest} sx={{ borderRadius: "10px", border: "1px solid", borderColor: "divider", borderLeft: "4px solid", borderLeftColor: color,
      bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, featured ? 0.075 : 0.05) : theme.palette.background.paper, backgroundImage: "none", overflow: "hidden", flexShrink: 0 }}>
    <Stack direction="row" alignItems="stretch" sx={{ height: "100%", px: featured ? 1.1 : 0.8, py: featured ? 0.75 : 0.45, gap: 0.7 }}>
      <Stack flex={1} minWidth={0} justifyContent="center" gap={0.35}>
        <Stack direction="row" alignItems="center" gap={0.5} sx={{ minWidth: 0 }}>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Только для тебя" sx={{ fontSize: 12, color: "text.secondary" }} />}
          <Typography fontSize={featured ? 12 : 10} color={color} fontWeight={700} noWrap>{entry.name}</Typography>
          {scope && <Typography fontSize={10} color="text.secondary" noWrap>{scope}</Typography>}
          <Typography color="text.secondary" fontSize={10} noWrap sx={{ ml: "auto" }}>{timestamp}</Typography>
        </Stack>
        <Box component="div" className={`df-card-details ${expanded ? "df-card-details-open" : ""}`} aria-hidden={!expanded}>
          <Box component="div" sx={{ minHeight: 0, overflow: "hidden" }}>
            <Box component="div" sx={{ maxHeight: 42, overflowY: "auto", pt: 0.35, pb: 0.2 }}>
              {entry.groups?.length ? <Stack spacing={0.35}>
                {entry.groups.map((group, index) => <Stack key={index} direction="row" spacing={0.35} alignItems="center" flexWrap="wrap" useFlexGap>
                  {group.label && <Typography color="text.secondary" fontSize={11}>{group.label}</Typography>}
                  {group.values.map(([value, kept], position) => <Box component="span" key={position} sx={{ minWidth: 22, height: 22, px: 0.35,
                    display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "5px", fontSize: 13, fontWeight: 700,
                    bgcolor: "action.selected", opacity: kept ? 1 : 0.45, textDecoration: kept ? "none" : "line-through",
                    color: kept && group.type === "d20" && value === 20 ? "success.main" : kept && group.type === "d20" && value === 1 ? "error.main" : "text.primary" }}>{value}</Box>)}
                  {singleGroup && extra !== 0 && <Typography component="span" fontSize={13} fontWeight={650}>{extra > 0 ? `+ ${extra}` : `− ${Math.abs(extra)}`}</Typography>}
                </Stack>)}
              </Stack> : <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{entry.summary}</Typography>}
              {entry.groups?.length && !singleGroup ? <Typography display="block" variant="caption" sx={{ overflowWrap: "anywhere", mt: 0.5, fontSize: 11, color: "text.secondary", whiteSpace: "pre-wrap" }}>{entry.summary.replace(/ \| /g, "\n")}</Typography> : null}
            </Box>
          </Box>
        </Box>
        <Typography color={featured && expanded ? "text.secondary" : "text.primary"} fontSize={featured && expanded ? 11 : 12}
          fontWeight={featured && expanded ? 400 : 650} noWrap title={entry.notation}>{entry.notation}</Typography>
      </Stack>
      <Box component="div" className="df-card-result" sx={{ flexShrink: 0, width: featured ? 89 : 82, borderLeft: featured ? "1px solid" : "none", borderColor: "divider" }}>
        <Typography className="df-card-total" fontWeight={800} color="primary.main" sx={{ fontVariantNumeric: "tabular-nums" }}>{entry.total}</Typography>
        <Stack direction="row" className="df-card-actions" spacing={0}>
          <Tooltip title="Повторить бросок" enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener><span>
            <IconButton size="small" aria-label="Повторить бросок" disabled={busy} onClick={() => onReroll(entry)}><RefreshIcon sx={{ fontSize: 16 }} /></IconButton>
          </span></Tooltip>
          {featured && <Tooltip title="Воспроизвести анимацию" enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener><span>
            <IconButton size="small" aria-label="Просмотреть прежний бросок" disabled={busy || !entry.replay} onClick={() => onReplay(entry)}><PlayCircleOutlineIcon sx={{ fontSize: 16 }} /></IconButton>
          </span></Tooltip>}
          <Tooltip title={expanded ? "Свернуть карточку" : "Развернуть карточку"} enterDelay={400} leaveDelay={0} disableInteractive disableFocusListener>
            <IconButton size="small" aria-label={expanded ? "Свернуть карточку" : "Развернуть карточку"} aria-expanded={expanded} onClick={toggle}>
              <ExpandMoreIcon sx={{ fontSize: 17, transform: expanded ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
            </IconButton>
          </Tooltip>
        </Stack>
      </Box>
    </Stack>
  </Paper>;
});

function ActionCard({ entry, gm, refresh }: { entry: HistoryEntry; gm: boolean; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = entry.trial && !entry.trial.applied;
  async function resolve(apply: boolean) {
    setBusy(true);
    try {
      await confirmTrial(entry.id, apply);
      refresh();
    } catch (error) {
      setError(String(error));
    } finally { setBusy(false); }
  }
  return <Paper elevation={3} sx={{ width: "100%", borderRadius: "10px", p: 1, backgroundImage: "none" }}>
    <Stack direction="row" alignItems="center" gap={0.75}>
      <Typography fontSize={13} fontWeight={650} flex={1} noWrap title={entry.actionTarget}>{entry.actionTarget}</Typography>
      {entry.trial ? <Typography fontSize={15} fontWeight={750} color="error.main">{entry.total} урона</Typography>
        : <Typography fontSize={13} color="text.secondary">{entry.summary}</Typography>}
      {pending && gm && <>
        <Button size="small" variant="contained" disabled={busy} onClick={() => resolve(true)}
          sx={{ textTransform: "none", py: 0.25, minWidth: 0 }}>Применить</Button>
        <Button size="small" disabled={busy} onClick={() => resolve(false)}
          sx={{ textTransform: "none", py: 0.25, minWidth: 0 }}>Отмена</Button>
      </>}
      {entry.trial?.applied && <Typography fontSize={12} color="success.main">Применено</Typography>}
    </Stack>
    {entry.trial && entry.notation && <Typography fontSize={11} color="text.secondary">{entry.notation}</Typography>}
    {error && <Typography fontSize={12} color="error.main">{error}</Typography>}
  </Paper>;
}
