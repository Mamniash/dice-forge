import OBR from "@owlbear-rodeo/sdk";
import { Alert, Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryIcon from "@mui/icons-material/History";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import { useEffect, useRef, useState } from "react";
import { getPluginId } from "../plugin/getPluginId";
import { HistoryEntry, historyKey, readHistory, REPLAY_CHANNEL } from "./history";
import { submitRoll } from "./submitRoll";
import type { RollResponse } from "./bridge";

const POPOVER_ID = getPluginId("results");
const SOURCE = getPluginId("result-reroll");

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
  const [cleared, setCleared] = useState(0);
  const [seen, setSeen] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const storage = useRef("");
  const preference = useRef("");
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const requestId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const recent = history.filter(entry => entry.timestamp > cleared).slice(0, 10);
  const entries = showAll ? history : recent;
  const displayed = expanded && (entries.length > 0 || showAll);
  const unseen = history.filter(entry => entry.timestamp > seen && entry.timestamp > cleared).length;
  const newest = history[0]?.timestamp ?? 0;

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
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [expanded, newest, showAll]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let lastSize = "";
    const resize = () => {
      const width = displayed ? 354 : 172;
      const height = Math.ceil(element.getBoundingClientRect().height);
      const next = `${width}:${height}`;
      if (next === lastSize) return;
      lastSize = next;
      void Promise.all([OBR.popover.setWidth(POPOVER_ID, width), OBR.popover.setHeight(POPOVER_ID, height)]).catch(console.warn);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [displayed]);

  function toggle() {
    if (!displayed) { setExpanded(true); setShowAll(!recent.length); }
    else { setExpanded(false); setShowAll(false); setSeen(newest); setError(""); }
  }

  async function reroll(entry: HistoryEntry) {
    if (busy) return;
    setError(""); setBusy(true);
    const id = crypto.randomUUID(); requestId.current = id;
    try {
      const role = await submitRoll(id, entry.notation, entry.target, SOURCE);
      if (entry.target === "gm_only" && role !== "GM") { requestId.current = null; setBusy(false); return; }
      if (requestId.current === id) timer.current = setTimeout(() => { requestId.current = null; setBusy(false); setError("Dice Forge не ответил"); }, 35000);
    } catch (e) { requestId.current = null; setBusy(false); setError(e instanceof Error ? e.message : String(e)); }
  }

  function replay(entry: HistoryEntry) {
    setError("");
    void OBR.broadcast.sendMessage(REPLAY_CHANNEL, { id: entry.id }, { destination: "LOCAL" }).catch(error => setError(String(error)));
  }

  return <Box component="div" ref={root} sx={{ p: 0.6, width: "100%", boxSizing: "border-box" }}>
    <Stack spacing={0.75} alignItems="flex-end">
      {displayed && <>
        {showAll && <Typography variant="subtitle2" sx={{ bgcolor: "background.paper", px: 1.2, py: 0.5, borderRadius: "8px" }}>История бросков</Typography>}
        <Box component="div" ref={list} data-testid="roll-feed" sx={{ width: "100%", maxHeight: 380, overflowY: "auto", py: 0.35 }}>
          <Stack spacing={0.75} alignItems="flex-end">
            {entries.length === 0 && <Typography color="text.secondary" textAlign="center" variant="body2" py={2}>Пока нет бросков</Typography>}
            {[...entries].reverse().map(entry => <ResultCard key={entry.id} entry={entry} newest={entry.id === entries[0]?.id} onReroll={() => void reroll(entry)} onReplay={() => replay(entry)} busy={busy} />)}
          </Stack>
        </Box>
        {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
        <Stack direction="row" gap={0.6} alignItems="center">
          <Paper elevation={2} sx={{ borderRadius: "7px" }}><Tooltip title="Свернуть"><IconButton aria-label="Свернуть результаты" size="small" onClick={toggle}><ExpandMoreIcon /></IconButton></Tooltip></Paper>
          <Paper elevation={2} sx={{ borderRadius: "7px" }}><Tooltip title={showAll ? "Недавние" : "Вся история"}><IconButton size="small" aria-label={showAll ? "Недавние" : "Вся история"} color={showAll ? "primary" : "default"} onClick={() => setShowAll(value => !value)}><HistoryIcon fontSize="small" /></IconButton></Tooltip></Paper>
          {!showAll && <Paper elevation={2} sx={{ borderRadius: "7px" }}><Button size="small" color="inherit" sx={{ textTransform: "none", fontSize: 12, minHeight: 34 }}
            onClick={() => { setCleared(newest); setSeen(newest); setError(""); }}>Очистить ленту</Button></Paper>}
        </Stack>
      </>}
      {!displayed && <Paper elevation={4} sx={{ width: "100%", borderRadius: "9px" }}><Button fullWidth color="inherit" size="small" onClick={toggle} aria-label="Открыть результаты"
        sx={{ minHeight: 35, textTransform: "none", justifyContent: "space-between", px: 1.2, gap: 0.5 }}>
        <HistoryIcon color="primary" fontSize="small" />
        <Typography variant="body2" fontWeight={600}>Броски</Typography>
        {unseen > 0 && <Typography variant="caption" sx={{ bgcolor: "primary.main", color: "primary.contrastText", borderRadius: 1.3, minWidth: 18, px: 0.35, textAlign: "center" }}>{unseen}</Typography>}
        <ExpandLessIcon fontSize="small" />
      </Button></Paper>}
    </Stack>
  </Box>;
}

function ResultCard({ entry, newest, onReroll, onReplay, busy }: { entry: HistoryEntry; newest: boolean; onReroll: () => void; onReplay: () => void; busy: boolean }) {
  const [override, setOverride] = useState<boolean | undefined>();
  const expanded = override ?? newest;
  const color = entry.color && /^#[0-9a-f]{3,8}$/i.test(entry.color) ? entry.color : "primary.main";
  const scope = { everyone: "", self: "Только я", dm: "Я и мастер", gm_only: "Только мастер" }[entry.target];
  const timestamp = new Date(entry.timestamp).toLocaleTimeString("ru-RU");
  const toggle = () => setOverride(!expanded);
  function buttons() {
    return <Stack direction="row" spacing={0.1}>
      <Tooltip title="Повторить бросок"><span><IconButton size="small" aria-label="Повторить бросок" disabled={busy} onClick={onReroll}><RefreshIcon sx={{ fontSize: 17 }} /></IconButton></span></Tooltip>
      {expanded && <Tooltip title={entry.replay ? "Просмотреть прежний бросок" : "Запись анимации недоступна"}><span><IconButton size="small" aria-label="Просмотреть прежний бросок" disabled={busy || !entry.replay} onClick={onReplay}><PlayCircleOutlineIcon sx={{ fontSize: 17 }} /></IconButton></span></Tooltip>}
      <Tooltip title={expanded ? "Свернуть карточку" : "Развернуть карточку"}><IconButton size="small" aria-label={expanded ? "Свернуть карточку" : "Развернуть карточку"} onClick={toggle}>{expanded ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}</IconButton></Tooltip>
    </Stack>;
  }
  if (!expanded) return <Paper elevation={3} sx={{ width: "78%", borderRadius: "8px", borderTop: "2px solid", borderColor: color, py: 0.65, px: 1, bgcolor: "background.paper" }}>
    <Stack direction="row" gap={0.65} alignItems="center">
      <Box component="div" flex={1} minWidth={0}>
        <Typography color="text.secondary" fontSize={10} noWrap>{entry.name} · {timestamp}</Typography>
        <Typography fontSize={12} fontWeight={700} noWrap>{entry.notation}</Typography>
      </Box>
      <Typography fontSize={18} fontWeight={800} color="primary.main">{entry.total}</Typography>{buttons()}
    </Stack>
  </Paper>;
  return <Paper elevation={4} sx={{ width: "100%", borderRadius: "9px", borderTop: "3px solid", borderColor: color, py: 0.85, px: 1.1, bgcolor: "background.paper" }}>
    <Stack direction="row" alignItems="flex-start" gap={0.8}>
      <Box component="div" sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" alignItems="center" spacing={0.45}>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Скрытый бросок" sx={{ fontSize: 12, color: "text.secondary" }} />}
          <Typography variant="subtitle2" color={color} noWrap sx={{ flex: 1 }}>{entry.name}{scope && <Typography component="span" color="text.secondary" fontSize={10}> · {scope}</Typography>}</Typography>
          <Typography color="text.secondary" variant="caption" fontSize={10}>{timestamp}</Typography>
        </Stack>
        <Typography color="text.secondary" variant="caption" sx={{ overflowWrap: "anywhere", display: "block", mb: 0.6 }}>{entry.notation}</Typography>
        {entry.groups?.length ? <Stack spacing={0.35}>
          {entry.groups.map((group, index) => <Stack key={index} direction="row" spacing={0.35} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="caption" color="text.secondary" fontSize={11}>{group.label ? `${group.label} · ` : ""}{group.type}</Typography>
            {group.values.map(([value, kept], position) => <Box component="span" key={position} sx={{ minWidth: 22, height: 22, px: 0.35,
              display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "5px", fontSize: 12, fontWeight: 700,
              bgcolor: "action.selected", opacity: kept ? 1 : 0.45, textDecoration: kept ? "none" : "line-through",
              color: kept && group.type === "d20" && value === 20 ? "success.main" : kept && group.type === "d20" && value === 1 ? "error.main" : "text.primary" }}>{value}</Box>)}
          </Stack>)}
        </Stack> : <Typography variant="caption" sx={{ overflowWrap: "anywhere" }}>{entry.summary}</Typography>}
      </Box>
      <Stack alignItems="center" spacing={0.15}>
        {buttons()}
        <Box component="div" sx={{ px: 0.9, minWidth: 46, py: 0.4, borderRadius: "7px", bgcolor: "action.selected", textAlign: "center" }}>
          <Typography fontWeight={800} fontSize={25} lineHeight={1.2}>{entry.total}</Typography>
        </Box>
      </Stack>
    </Stack>
    {entry.groups?.length ? <Typography display="block" variant="caption" sx={{ overflowWrap: "anywhere", mt: 0.65, fontSize: 11, color: "text.secondary", whiteSpace: "pre-wrap" }}>{entry.summary.replace(/ \| /g, "\n")}</Typography> : null}
  </Paper>;
}
