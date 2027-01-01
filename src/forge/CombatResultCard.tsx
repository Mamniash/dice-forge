import { Box, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { alpha, lighten } from "@mui/material/styles";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { conditions } from "./conditions";
import { conditionIcon } from "./conditionIcons";
import { confirmCombat } from "./combatConfirmation";
import UndoIcon from "@mui/icons-material/Undo";
import { memo, useState } from "react";
import type { HistoryEntry } from "./history";
import type { CombatRow } from "./combatHistory";

function SaveDice({ row }: { row: CombatRow }) {
  if (!row.dice || row.modifier === undefined || row.total === undefined) return <Typography fontSize={12} color="text.secondary">—</Typography>;
  const keptIndex = row.dice.indexOf(row.total - row.modifier - (row.d4 ?? []).reduce((sum, n) => sum + n, 0));
  return <div className="df-save-dice">
    <Stack direction="row" alignItems="center" gap={0.45} justifyContent="center" useFlexGap>
      {row.dice.map((die, index) => <Box component="span" key={index} className="df-history-die" data-die="d20" sx={{
        minWidth: 22, height: 23, px: 0.4, display: "inline-flex", alignItems: "center", justifyContent: "center",
        bgcolor: "action.selected", fontSize: 13, fontWeight: 700,
        opacity: index === keptIndex ? 1 : 0.4, textDecoration: index === keptIndex ? "none" : "line-through",
      }}>{die}</Box>)}
    </Stack>
    {row.d4?.map((value, i) => <Stack key={i} direction="row" alignItems="center" gap={0.25}>
      <Typography fontSize={12}>{value > 0 ? "+" : "−"}</Typography>
      <span className="df-history-die" data-die="d4">{Math.abs(value)}</span>
    </Stack>)}
    <Typography fontSize={12} fontWeight={600} color="text.secondary"
      sx={{ minWidth: "2ch", textAlign: "left", whiteSpace: "nowrap" }}>
      {[row.modifier + (row.exhaustion ?? 0), -(row.exhaustion ?? 0)].filter(Boolean)
        .map(n => n > 0 ? `+${n}` : `−${Math.abs(n)}`).join(" ")}
    </Typography>
  </div>;
}

export const CombatResultCard = memo(function CombatResultCard({ entry, arriving, onReplay, gm, refresh }: {
  gm: boolean; refresh: () => void;
  entry: HistoryEntry; arriving: boolean; onReplay: (entry: HistoryEntry) => void;
}) {
  const combat = entry.combat!;
  const saves = combat.kind === "saves";
  const hasEffects = combat.rows.some(row => row.effects?.length);
  const [expanded, setExpanded] = useState(false);
  const undo = combat.kind === "undo" || combat.decision === "undone";
  const pending = gm && entry.combatTargets && combat.decision === "pending";
  const canUndo = gm && entry.combatTargets && combat.decision === "applied";
  const [values, setValues] = useState(() => combat.rows.map(row => String(row.damage ?? 0)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve(operation: "apply" | "cancel" | "undo") {
    setBusy(true);
    setError("");
    try {
      await confirmCombat(entry.id, operation, values.map(Number));
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  }
  const Icon = saves ? ShieldOutlinedIcon : undo ? UndoIcon : BoltOutlinedIcon;
  const accent = saves ? "primary" : undo ? "success" : "error";

  return <Paper elevation={4} data-testid="combat-card" className={`df-combat-card ${arriving ? "df-combat-arriving" : ""}`}
    sx={{ width: "100%", border: "1px solid", borderColor: "divider", borderRadius: "12px", overflow: "hidden", flexShrink: 0,
      bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.075) : theme.palette.background.paper,
      backgroundImage: "none" }}>
    <Stack direction="row" alignItems="center" sx={{ px: 1.15, pt: 1, pb: expanded ? 0.6 : 1, gap: 0.8 }}>
      <Box component="div" sx={{ width: 34, height: 34, borderRadius: "9px", flexShrink: 0, display: "grid", placeItems: "center",
        color: `${accent}.main`, bgcolor: theme => alpha(theme.palette[accent].main, 0.13) }}><Icon fontSize="small" /></Box>
      <Stack flex={1} minWidth={0} gap={0.1}>
        <Stack direction="row" alignItems="center" gap={0.5}>
          <Typography fontSize={15} fontWeight={750} noWrap>{entry.name}</Typography>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Только я" sx={{ fontSize: 13, color: "text.secondary" }} />}
        </Stack>
        {hasEffects && <Stack direction="row" gap={0.3} flexWrap="wrap" useFlexGap>
          {[...new Set(combat.rows.flatMap(row => row.effects ?? []))].map(id =>
            <Box key={id} component="img" src={conditionIcon(id)} title={conditions[id]} alt={conditions[id]}
              sx={{ width: 18, height: 18 }} />)}
        </Stack>}
        {combat.actor && <Typography noWrap color="text.secondary" fontSize={11}>{combat.actor}</Typography>}
        {saves && <Typography color="text.secondary" fontSize={11}>{entry.notation.split("·")[0].trim()}</Typography>}
      </Stack>
      {pending && <>
        <IconButton aria-label={hasEffects ? "Применить эффекты" : "Применить урон"} size="small" disabled={busy || values.some(v => !/^\d+$/.test(v))}
          onClick={() => resolve("apply")} sx={{ color: "#fff", bgcolor: "success.dark", borderRadius: "6px",
            "&:hover": { bgcolor: "success.main" } }}><CheckRoundedIcon fontSize="small" /></IconButton>
        <IconButton aria-label={hasEffects ? "Отменить эффекты" : "Отменить урон"} size="small" disabled={busy} onClick={() => resolve("cancel")}
          sx={{ color: "#fff", bgcolor: "error.dark", borderRadius: "6px",
            "&:hover": { bgcolor: "error.main" } }}><CloseRoundedIcon fontSize="small" /></IconButton>
      </>}
      {canUndo && <IconButton aria-label="Отменить применение" size="small" disabled={busy}
        onClick={() => resolve("undo")}><UndoIcon fontSize="small" /></IconButton>}
      {entry.replay && <Tooltip title="Воспроизвести анимацию" enterDelay={350} disableInteractive>
        <span><IconButton size="small" aria-label="Просмотреть прежний бросок" onClick={() => onReplay(entry)}><PlayCircleOutlineIcon fontSize="small" /></IconButton></span>
      </Tooltip>}
      <Tooltip title={expanded ? "Свернуть таблицу" : "Развернуть таблицу"} enterDelay={350} disableInteractive>
        <IconButton size="small" aria-label={expanded ? "Свернуть таблицу" : "Развернуть таблицу"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ExpandMoreIcon sx={{ transform: expanded ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
        </IconButton>
      </Tooltip>
    </Stack>
    {error && <Typography color="error.main" fontSize={12} sx={{ px: 1, pb: 1 }}>{error}</Typography>}
    <Box component="div" className={`df-card-details ${expanded ? "df-card-details-open" : ""}`} aria-hidden={!expanded}>
      <Box component="div" sx={{ minHeight: 0, overflow: "hidden" }}>
        <Box component="div" sx={{ mx: 1.15, mb: 1.1, border: "1px solid", borderColor: "divider", borderRadius: "8px", overflow: "hidden",
          "& .df-combat-table": {
            width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontVariantNumeric: "tabular-nums",
            "& th": { fontSize: 11, fontWeight: 600, color: "text.secondary", px: 0.65, py: 0.8, bgcolor: "background.paper", textAlign: "center" },
            "& td": { px: 0.65, py: 0.8, borderTop: "1px solid", borderColor: "divider", textAlign: "center", fontSize: 13 },
            "& th:first-of-type, & td:first-of-type": { textAlign: "left", pl: 1 },
            "& tbody tr:hover": { bgcolor: "action.hover" },
          },
        }}>
          <table aria-label={entry.name} className="df-combat-table">
            <colgroup>{saves ? <><col style={{ width: "34%" }} /><col style={{ width: "29%" }} /><col style={{ width: "15%" }} /><col style={{ width: "22%" }} /></> : <><col style={{ width: "70%" }} /><col style={{ width: "30%" }} /></>}</colgroup>
            <thead><tr><th>Цель</th>{saves ? <><th>Бросок</th><th>Итог</th><th>Результат</th></> : <><th>{undo ? "Отмена" : "Урон"}</th></>}</tr></thead>
            <tbody>{combat.rows.map((row, index) => <tr key={index}>
              <td>
                <Typography fontSize={12.5} fontWeight={650} sx={{ overflowWrap: "anywhere", lineHeight: 1.3 }}>{row.name}</Typography>
                {row.effects?.length ? <Stack direction="row" gap={0.4} mt={0.45} flexWrap="wrap" useFlexGap>
                  {row.effects.map(id => <Box key={id} component="img" src={conditionIcon(id)}
                    title={conditions[id]} alt={conditions[id]} sx={{ width: 22, height: 22 }} />)}
                </Stack> : null}
              </td>
              {saves ? <>
                <td><SaveDice row={row} /></td>
                <td><Typography fontSize={17} fontWeight={800}>{row.total}</Typography></td>
                <td><Box component="span" sx={{ display: "inline-flex", borderRadius: "6px", px: 0.65, py: 0.35,
                  fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", color: row.success ? "success.main" : "error.main",
                  bgcolor: theme => alpha(theme.palette[row.success ? "success" : "error"].main, 0.14) }}>{row.success ? "✓ Успех" : "× Провал"}</Box></td>
              </> : <>
                <td>{pending ? <Box component="input" type="number" min={0} step={1} value={values[index]}
                  aria-label={"Урон · " + row.name} disabled={busy}
                  onChange={event => {
                    const value = event.target.value;
                    setValues(old => old.map((v, i) => i === index ? value : v));
                  }}
                  sx={{ width: "100%", textAlign: "center", fontSize: 15, fontWeight: 700, borderRadius: "6px",
                    color: "text.primary", bgcolor: "background.paper", border: "1px solid", borderColor: "divider" }} />
                  : <Typography fontSize={17} fontWeight={800} color={row.damage ? `${accent}.main` : "text.secondary"}>
                    {row.damage === 0 ? "0" : `${undo ? "+" : "−"}${row.damage}`}
                  </Typography>}</td>
              </>}
            </tr>)}</tbody>
          </table>
        </Box>
      </Box>
    </Box>
  </Paper>;
});
