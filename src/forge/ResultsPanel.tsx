import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { lighten } from "@mui/material/styles";
import SimpleBar from "simplebar-react";
import "simplebar-react/dist/simplebar.min.css";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import SvgIcon from "@mui/material/SvgIcon";
import { conditions } from "./conditions";
import { conditionIcon } from "./conditionIcons";
import { effectConditions } from "./effects";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { HistoryGroup, HistoryEntry, historyKey, readHistory, REPLAY_CHANNEL } from "./history";
import { useFrameSize, useHostSize } from "./useHostSize";
import { confirmTrial } from "./trial";
import { CombatResultCard } from "./CombatResultCard";
import "./panelMotion.css";

export const HISTORY_POPOVER_ID = getPluginId("history-feed");
export const FEED_WIDTH = 369;
export const DOCK_WIDTH = 112;
const DOCK_FRAME_WIDTH = DOCK_WIDTH + 4;
export const DOCK_HEIGHT = 48;
// The result list has 2 px of bottom padding; this leaves a matching gap above and below the dock.
const FEED_OFFSET = 42;
const FEED_HEIGHT = 400;
const HISTORY_PAGE_SIZE = 12;

const setWidth = (width: number) => OBR.popover.setWidth(HISTORY_POPOVER_ID, width);
const setHeight = (height: number) => OBR.popover.setHeight(HISTORY_POPOVER_ID, height);

function useHistorySize(expanded: boolean, frame: { width: number; height: number }) {
  const resize = useHostSize(setWidth, setHeight);
  const [height, setFullHeight] = useState(FEED_HEIGHT + FEED_OFFSET);
  const ready = frame.width >= FEED_WIDTH - 8 && frame.height >= height - 2;
  const shrink = useCallback(() => resize(DOCK_FRAME_WIDTH, DOCK_HEIGHT), [resize]);

  useLayoutEffect(() => {
    if (expanded) {
      resize(FEED_WIDTH, height);
      return;
    }
    if (!ready || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shrink();
      return;
    }
    // A fallback for interrupted transitions, including background tabs.
    const timer = window.setTimeout(shrink, 200);
    return () => window.clearTimeout(timer);
  }, [expanded, height, ready, resize, shrink]);

  useEffect(() => {
    let disposed = false;
    void OBR.viewport.getHeight().then(value => {
      if (disposed || !Number.isFinite(value) || value <= 0) return;
      setFullHeight(Math.min(FEED_HEIGHT, Math.max(120, value - 90)) + FEED_OFFSET);
    }).catch(console.warn);
    return () => { disposed = true; };
  }, []);

  return { shrink, ready, feedHeight: height - FEED_OFFSET };
}

type HistoryPreference = { expanded: boolean; cleared: number; clearedIds?: string[]; seen: number };
const defaultPreference: HistoryPreference = { expanded: false, cleared: 0, seen: 0 };

function readPreference(key: string): HistoryPreference {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}");
    return { expanded: data.expanded === true, cleared: Number(data.cleared) || 0,
      seen: Number(data.seen) || 0,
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
  const { history, preference, updatePreference, loaded } = useHistoryView();
  const { expanded } = preference;
  const displayed = loaded && expanded;
  const newest = history[0]?.timestamp ?? 0;
  const unseen = history.filter(entry => isRecent(entry, preference) && entry.timestamp > preference.seen).length;

  function toggle() {
    updatePreference({ expanded: !expanded, seen: newest });
  }

  return <Box component="div" className="df-results" sx={{ position: "absolute", right: 0, bottom: 4 }}>
    <Paper elevation={1} sx={{ borderRadius: "999px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none", width: DOCK_WIDTH - 3, height: 36 }}>
      <Button className="df-history-toggle" fullWidth disableRipple color="inherit" size="small" disabled={!loaded}
        onClick={toggle} aria-expanded={displayed}
        aria-label={displayed ? "Свернуть историю" : "Открыть историю"}
        sx={{ height: 36, textTransform: "none", justifyContent: "space-between", px: 0.85, gap: 0.45, borderRadius: "999px" }}>
        <Typography fontSize={12} fontWeight={650} sx={{ flex: 1, textAlign: "center" }}>История</Typography>
        {unseen > 0 && <Box component="div" sx={{ position: "absolute", top: -4, right: 3, fontSize: 10, bgcolor: "primary.main", color: "primary.contrastText", borderRadius: "7px", minWidth: 17, px: 0.35, textAlign: "center" }}>{unseen}</Box>}
        <ExpandLessIcon sx={{ fontSize: 17, transform: displayed ? "rotate(180deg)" : "none", transition: "transform 180ms ease" }} />
      </Button>
    </Paper>
  </Box>;
}

export function ResultsPanel() {
  const view = useHistoryView();
  const { history, preference, loaded, updatePreference } = view;
  const { expanded, cleared } = preference;
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const allEntries = history.filter(entry => isRecent(entry, preference));
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
  const entries = allEntries.slice(0, historyLimit);
  const beforePrepend = useRef<{ height: number; top: number }>();
  const newestId = entries[0]?.id;
  const newestCombat = entries[0]?.combat?.kind;
  const frame = useFrameSize();
  const displayed = loaded && expanded;
  const { shrink, ready, feedHeight } = useHistorySize(displayed, frame);
  const newest = history[0]?.timestamp ?? 0;
  const lastId = useRef<string>();
  const initialized = useRef(false);
  const [arriving, setArriving] = useState<string>();

  useEffect(() => {
    if (loaded && expanded && newest > preference.seen) updatePreference({ seen: newest });
  }, [loaded, expanded, newest, preference.seen, updatePreference]);

  useEffect(() => {
    if (!expanded) setError("");
  }, [expanded]);

  useLayoutEffect(() => {
    if (!loaded) return;
    if (initialized.current && displayed && ready && newestId && lastId.current !== newestId) setArriving(newestId);
    initialized.current = true;
    lastId.current = newestId;
  }, [loaded, displayed, ready, newestId]);

  useLayoutEffect(() => {
    if (!displayed || !ready) return;
    const element = list.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [displayed, ready, newestId, newestCombat, cleared, feedHeight]);

  function loadOlder() {
    if (!displayed || !ready) return;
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

  function clearFeed() {
    updatePreference({ cleared: Date.now(), clearedIds: history.map(entry => entry.id), seen: newest, expanded: false });
  }

  const replay = useCallback((entry: HistoryEntry) => {
    setError("");
    void OBR.broadcast.sendMessage(REPLAY_CHANNEL, { id: entry.id }, { destination: "LOCAL" }).catch(error => setError(String(error)));
  }, []);

  return <Box component="div" className="df-results"
    onMouseDownCapture={event => {
      if (event.button === 0 && !(event.target as Element).closest(".simplebar-track, input")) {
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
      }
    }}
    onDragStart={event => event.preventDefault()}
    sx={{ position: "absolute", right: 0, bottom: 0, width: "100%", height: FEED_OFFSET }}>
    <Box component="div" className={`df-history-sheet ${displayed && ready ? "df-history-visible" : ""}`} aria-hidden={!displayed || !ready}
      sx={{ position: "absolute", right: 0, bottom: FEED_OFFSET, width: FEED_WIDTH, height: feedHeight, display: "flex", flexDirection: "column", pl: "6px" }}
      onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && !displayed) shrink();
      }}>
      <SimpleBar className="df-history-scroll" autoHide style={{ flex: 1, minHeight: 0, height: "100%" }}
        scrollableNodeProps={{ ref: list, onScroll: loadOlder, "data-testid": "roll-feed", style: { overflowAnchor: "none" } }}>
        <Stack alignItems="flex-end" sx={{ gap: "6px", flex: 1, justifyContent: "flex-end", py: "2px" }}>
          {entries.length === 0 && <Paper elevation={1} sx={{ alignSelf: "flex-end", px: 1.5, py: 1, borderRadius: "8px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none" }}>
            <Typography color="text.secondary" textAlign="center" variant="body2">{cleared ? "История очищена" : "Пока нет записей"}</Typography>
          </Paper>}
          {[...entries].reverse().map(entry => entry.combat ? <CombatResultCard key={entry.id} entry={entry} gm={view.gm} refresh={view.refresh} arriving={entry.id === arriving && entry.id === newestId} onReplay={replay} /> :
            <ResultCard key={entry.id} entry={entry} gm={view.gm} refresh={view.refresh} arriving={entry.id === arriving && entry.id === newestId} onReplay={replay} />)}
        </Stack>
      </SimpleBar>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Box>

    {loaded && ready && (
      <Paper elevation={1} className={`df-dock-clear ${displayed ? "df-dock-clear-visible" : ""}`} aria-hidden={!displayed}
        sx={{ position: "absolute", right: DOCK_WIDTH + 2, bottom: 4, borderRadius: "999px", bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.06) : theme.palette.background.paper, backgroundImage: "none" }}>
        <Tooltip title="Очистить историю и свернуть" enterDelay={350} disableInteractive disableFocusListener><span>
          <IconButton aria-label="Очистить историю" disabled={!displayed || !entries.length} onClick={clearFeed} size="small" sx={{ width: 43, height: 36, borderRadius: "999px" }}><DeleteOutlineIcon /></IconButton>
        </span></Tooltip>
      </Paper>
    )}
  </Box>;
}

function RollDice({ groups, total, notation, modifiers }: { groups?: HistoryGroup[]; total: number; notation?: string; modifiers?: number[] }) {
  if (!groups?.length) return null;
  const extra = total - groups.reduce((sum, group) => sum + (group.negative ? -group.total : group.total), 0);
  return <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap gap={0.45} sx={{ minWidth: 0 }}>
    {groups.map((group, index) => <Box key={index} component="span" sx={{ display: "contents" }}>
      {group.negative && <Typography fontSize={13}>−</Typography>}
      {group.values.map(([value, kept], position) => <Box component="span" key={position}
        title={group.type} data-die={group.type} className="df-history-die"
        sx={{ width: 26, height: 26, flexShrink: 0,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          fontSize: group.type === "d100" ? 11 : 14, fontWeight: 700, fontVariantNumeric: "tabular-nums", bgcolor: "action.selected",
          opacity: kept ? 1 : 0.45, textDecoration: kept ? "none" : "line-through",
          color: kept && group.type === "d20" && value === 20 ? "success.main" :
            kept && group.type === "d20" && value === 1 ? "error.main" : "text.primary" }}>{value}</Box>)}
    </Box>)}
    {(modifiers ?? (extra && !/[*/]/.test(notation ?? "") ? [extra] : [])).map((value, i) =>
      <Typography key={i} component="span" fontSize={14} fontWeight={700} noWrap>
        {value > 0 ? "+ " : "− "}{Math.abs(value)}
      </Typography>)}
  </Stack>;
}

function ActionHeading({ entry }: { entry: HistoryEntry }) {
  const action = entry.action;
  if (!action?.kind) return <>{entry.name}{entry.actionTarget && <> → {entry.actionTarget}</>}</>;
  const concentration = action.kind === "concentration";
  const save = action.kind === "save" || concentration;
  const attack = action.kind === "attack";
  const actor = entry.name && entry.name !== "GM" && entry.name !== entry.actionTarget ? entry.name : "";
  const title = concentration ? "Концентрация · ТЕЛ" : save ? (action.repeat ? "Повторный спас" : "Спас") + " " + action.ability
    : attack ? "Атака" : "Урон";
  const actorText = actor && <Box component="span" title={actor} sx={{
    minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", color: save ? "text.secondary" : "text.primary",
    fontWeight: save ? 500 : 700,
  }}>{save ? "против " : ""}{actor}</Box>;
  return <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0, whiteSpace: "nowrap" }}>
    <Box component="span" sx={{ display: "inline-flex", flexShrink: 0,
      color: save ? "primary.main" : attack ? "#f5c46e" : "error.main" }}>
      {save ? <ShieldOutlinedIcon sx={{ fontSize: 17 }} /> : attack
        ? <SvgIcon sx={{ fontSize: 17 }}><path d="M2 2l5 1 11 11 2-2 2 2-3 3 3 3-2 2-3-3-3 3-2-2 2-2L3 7 2 2Zm20 0-1 5-6 6-4-4 6-6 5-1ZM2 20l3-3-3-3 2-2 2 2 3-3 4 4-3 3 2 2-2 2-3-3-3 3-2-2Z" /></SvgIcon>
        : <BoltOutlinedIcon sx={{ fontSize: 17 }} />}
    </Box>
    <Box component="span" sx={{ flexShrink: 0 }}>{title} ·</Box>
    {actor && !save && <>{actorText}<span>→</span></>}
    <Box component="span" title={entry.actionTarget} sx={{ minWidth: 0, flexShrink: 0, maxWidth: save ? "48%" : "60%",
      overflow: "hidden", textOverflow: "ellipsis" }}>{entry.actionTarget}</Box>
    {save && actorText}
  </Box>;
}

const ResultCard = memo(function ResultCard({ entry, gm, refresh, arriving, onReplay }: {
  entry: HistoryEntry; gm: boolean; refresh: () => void; arriving: boolean;
  onReplay: (entry: HistoryEntry) => void;
}) {
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const color = entry.color && /^#[0-9a-f]{3,8}$/i.test(entry.color) ? entry.color : "primary.main";
  const scope = { everyone: "", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" }[entry.target];
  const diceCount = entry.groups?.reduce((count, group) => count + group.values.length, 0) ?? 0;
  const compact = !entry.actionTarget && entry.name.length <= 18 && diceCount <= 4;
  const action = entry.action;
  const damage = action?.damage;
  const total = String(damage?.total ?? entry.total);
  const pending = gm && entry.trial && !entry.trial.applied && !action?.decision;
  const status = action?.status ?? (entry.actionTarget && !entry.trial ? entry.summary : undefined);
  const decision = action?.decision ?? (entry.trial?.applied ? "applied" : undefined);
  const save = action?.kind === "save" || action?.kind === "concentration";
  const effect = action?.effect && effectConditions(action.effect);
  const appliedLabel = action?.kind === "damage" ? "Применён" : "Урон применён";
  const conditionOnly = action?.kind === "attack" && !damage;
  const outcome = save || conditionOnly ? status : decision === "applied" ? appliedLabel : decision === "cancelled" ? "Урон отменён" : status;
  const statusColor = outcome === "Промах" || outcome === "Провал" || outcome === "Прервана" ? "error.main"
    : outcome === "Урон" || decision === "cancelled" ? "text.primary" : "success.main";
  async function resolve(apply: boolean) {
    setApplying(true);
    setError("");
    try {
      await confirmTrial(entry.id, apply);
      refresh();
    } catch (error) {
      setError(String(error));
    } finally { setApplying(false); }
  }

  return <Paper elevation={4} data-testid="result-card"
    className={`df-result-card ${arriving ? "df-card-arriving" : ""}`}
    sx={{ width: compact ? "min(100%, 246px)" : "100%",
      ...(decision === "cancelled" && { filter: "brightness(0.7)", "&:hover": { filter: "brightness(0.7)" } }),
      flexShrink: 0, borderRadius: "10px", border: "1px solid", borderColor: "divider",
      borderLeft: "4px solid", borderLeftColor: color, backgroundImage: "none",
      bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.075) : theme.palette.background.paper }}>
    <Stack direction="row" alignItems="center" gap={0.75} sx={{ px: 1, py: compact ? 1 : 0.65 }}>
      <Stack flex={1} minWidth={0} gap={compact ? 1.5 : 0.5} direction={compact ? "row" : "column"}
        alignItems={compact ? "center" : "stretch"} flexWrap={compact ? "wrap" : "nowrap"} useFlexGap>
        <Stack direction="row" alignItems="center" gap={0.55}>
          {scope && <LockOutlinedIcon titleAccess={scope} sx={{ fontSize: 13, color: "text.secondary" }} />}
          <Typography fontSize={13} fontWeight={700} noWrap={Boolean(entry.actionTarget)}
            sx={{ minWidth: 0, lineHeight: 1.3, overflowWrap: "anywhere" }}>
            <ActionHeading entry={entry} />
          </Typography>
        </Stack>
        <Stack direction="row" alignItems="center" gap={0.6} flexWrap={action?.kind ? "nowrap" : "wrap"} useFlexGap>
          {outcome && !(action?.kind === "damage" && !decision && diceCount > 0) &&
            <Typography fontSize={13} fontWeight={700} color={statusColor} noWrap sx={{ flexShrink: 0 }}>
              {outcome}
            </Typography>}
          <RollDice groups={entry.groups} total={entry.total} notation={entry.notation} modifiers={entry.modifiers} />
          {damage && <Typography fontSize={13} fontWeight={700}>= {entry.total}</Typography>}
          {action?.kind === "concentration" && action.dc !== undefined &&
            <Typography fontSize={13} fontWeight={600} color="text.secondary">Сл {action.dc}</Typography>}
          {effect?.map(id => <Box key={id} component="img" src={conditionIcon(id)} alt={conditions[id]}
            title={action?.removeEffect ? "Снять · " + conditions[id] : conditions[id]}
            sx={{ width: 23, height: 23, flexShrink: 0,
              opacity: action?.removeEffect && decision === "applied" ? 0.45 : 1 }} />)}
          {pending && <Stack direction="row" gap={0.75} sx={{ ml: 0.25, flexShrink: 0 }}>
            <IconButton aria-label={save || conditionOnly ? (action?.removeEffect ? "Снять состояние" : "Наложить состояние") : effect ? "Применить урон и состояние" : "Применить урон"} size="small" disabled={applying} onClick={() => resolve(true)}
              sx={{ width: 30, height: 26, p: 0, borderRadius: "6px", color: "#fff", bgcolor: "success.dark",
                "&:hover": { bgcolor: "success.main", filter: "brightness(1.15)" } }}>
              <CheckRoundedIcon sx={{ fontSize: 23 }} />
            </IconButton>
            <IconButton aria-label="Отмена" size="small" disabled={applying} onClick={() => resolve(false)}
              sx={{ width: 30, height: 26, p: 0, borderRadius: "6px", color: "#fff", bgcolor: "error.dark",
                "&:hover": { bgcolor: "error.main", filter: "brightness(1.15)" } }}>
              <CloseRoundedIcon sx={{ fontSize: 23 }} />
            </IconButton>
          </Stack>}
        </Stack>
        {damage && <Stack direction="row" flexWrap="wrap" useFlexGap gap={0.6} alignItems="center">
          <Typography fontSize={13} fontWeight={700} color="text.primary">Урон</Typography>
          <RollDice groups={damage.groups} total={damage.total} />
        </Stack>}
        {(action?.reminder || (!action && entry.trial && entry.notation)) && <Typography fontSize={11} color="text.secondary">
          {action?.reminder ?? entry.notation}
        </Typography>}
        {error && <Typography fontSize={12} color="error.main">{error}</Typography>}
      </Stack>
      {!(action?.kind === "concentration" && !entry.groups) && <Stack direction="row" alignItems="center" gap={0.25} sx={{ flexShrink: 0 }}>
        <Typography color="primary.main" fontWeight={800} sx={{
          fontSize: 24, lineHeight: 1, fontVariantNumeric: "tabular-nums", textAlign: "right",
          width: "3ch", whiteSpace: "nowrap",
        }}>
          <span style={{ fontSize: total.length > 3 ? 72 / total.length : undefined }}>{total}</span>
        </Typography>
        {!(action?.kind === "damage" && !diceCount) && <Tooltip title="Воспроизвести анимацию"><span>
          <IconButton size="small" aria-label="Воспроизвести анимацию" disabled={!entry.replay} onClick={() => onReplay(entry)}>
            <PlayCircleOutlineIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </span></Tooltip>}
      </Stack>}
    </Stack>
  </Paper>;
});
