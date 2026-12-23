import { Box, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { alpha, lighten } from "@mui/material/styles";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import UndoIcon from "@mui/icons-material/Undo";
import { memo, useState } from "react";
import type { HistoryEntry } from "./history";
import type { CombatRow } from "./combatHistory";

function SaveDice({ row }: { row: CombatRow }) {
  if (!row.dice || row.modifier === undefined || row.total === undefined) return <Typography fontSize={12} color="text.secondary">—</Typography>;
  const keptIndex = row.dice.indexOf(row.total - row.modifier);
  return <Stack direction="row" alignItems="center" gap={0.45} justifyContent="center" flexWrap="wrap" useFlexGap>
    {row.dice.map((die, index) => <Box component="span" key={index} sx={{
      minWidth: 22, height: 23, px: 0.4, display: "inline-flex", alignItems: "center", justifyContent: "center",
      borderRadius: "5px", bgcolor: "action.selected", fontSize: 13, fontWeight: 700,
      opacity: index === keptIndex ? 1 : 0.4, textDecoration: index === keptIndex ? "none" : "line-through",
    }}>{die}</Box>)}
    {row.modifier !== 0 && <Typography fontSize={12} fontWeight={600} color="text.secondary">{row.modifier > 0 ? `+${row.modifier}` : `−${Math.abs(row.modifier)}`}</Typography>}
  </Stack>;
}

export const CombatResultCard = memo(function CombatResultCard({ entry, arriving, busy, onReplay }: {
  entry: HistoryEntry; arriving: boolean; busy: boolean; onReplay: (entry: HistoryEntry) => void;
}) {
  const combat = entry.combat!;
  const [expanded, setExpanded] = useState(true);
  const saves = combat.kind === "saves";
  const undo = combat.kind === "undo";
  const Icon = saves ? ShieldOutlinedIcon : undo ? UndoIcon : BoltOutlinedIcon;
  const accent = saves ? "primary" : undo ? "success" : "error";
  const showHealth = !saves && combat.rows.some(row => row.health);
  const timestamp = new Date(entry.timestamp).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return <Paper elevation={4} data-testid="combat-card" className={`df-combat-card ${arriving ? "df-combat-arriving" : ""}`}
    sx={{ width: "100%", border: "1px solid", borderColor: "divider", borderRadius: "12px", overflow: "hidden", flexShrink: 0,
      bgcolor: theme => theme.palette.mode === "dark" ? lighten(theme.palette.background.paper, 0.075) : theme.palette.background.paper,
      backgroundImage: "none" }}>
    <Stack direction="row" alignItems="center" sx={{ px: 1.15, pt: 1, pb: 0.6, gap: 0.8 }}>
      <Box component="div" sx={{ width: 34, height: 34, borderRadius: "9px", flexShrink: 0, display: "grid", placeItems: "center",
        color: `${accent}.main`, bgcolor: theme => alpha(theme.palette[accent].main, 0.13) }}><Icon fontSize="small" /></Box>
      <Stack flex={1} minWidth={0} gap={0.1}>
        <Stack direction="row" alignItems="center" gap={0.5}>
          <Typography fontSize={15} fontWeight={750} noWrap>{entry.name}</Typography>
          {entry.target !== "everyone" && <LockOutlinedIcon titleAccess="Только я" sx={{ fontSize: 13, color: "text.secondary" }} />}
        </Stack>
        <Typography color="text.secondary" fontSize={11}>{entry.notation} · {timestamp}</Typography>
      </Stack>
      {entry.replay && <Tooltip title="Воспроизвести анимацию" enterDelay={350} disableInteractive>
        <span><IconButton size="small" aria-label="Просмотреть прежний бросок" disabled={busy} onClick={() => onReplay(entry)}><PlayCircleOutlineIcon fontSize="small" /></IconButton></span>
      </Tooltip>}
      <Tooltip title={expanded ? "Свернуть таблицу" : "Развернуть таблицу"} enterDelay={350} disableInteractive>
        <IconButton size="small" aria-label={expanded ? "Свернуть таблицу" : "Развернуть таблицу"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ExpandMoreIcon sx={{ transform: expanded ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }} />
        </IconButton>
      </Tooltip>
    </Stack>
    <Stack direction="row" alignItems="center" gap={0.8} sx={{ mx: 1.15, mb: 0.9, px: 1, py: 0.65, borderRadius: "8px", bgcolor: "action.hover" }}>
      {saves ? <>
        <Typography fontSize={21} color="success.main" fontWeight={800} lineHeight={1}>{entry.total}</Typography>
        <Typography fontSize={12} color="text.secondary">Успехов</Typography>
        <Box component="div" sx={{ width: "1px", height: 23, bgcolor: "divider", mx: 0.35 }} />
        <Typography fontSize={21} color="error.main" fontWeight={800} lineHeight={1}>{combat.rows.length - entry.total}</Typography>
        <Typography fontSize={12} color="text.secondary">Провалов</Typography>
      </> : <>
        <Typography color={`${accent}.main`} fontSize={23} fontWeight={800} lineHeight={1}>{entry.total}</Typography>
        <Typography fontSize={12} color="text.secondary">{undo ? "Хитов восстановлено" : "Суммарный урон"}</Typography>
      </>}
      <Typography fontSize={11} color="text.secondary" sx={{ ml: "auto", whiteSpace: "nowrap" }}>Цели: {combat.rows.length}</Typography>
    </Stack>
    <Box component="div" className={`df-card-details ${expanded ? "df-card-details-open" : ""}`} aria-hidden={!expanded}>
      <Box component="div" sx={{ minHeight: 0, overflow: "hidden" }}>
        <Box component="div" className="df-combat-table-scroll" sx={{ mx: 1.15, mb: 1.1, maxHeight: 300, overflowY: "auto", border: "1px solid", borderColor: "divider", borderRadius: "8px" }}>
          <Box component="table" aria-label={entry.name} className="df-combat-table" sx={{
            width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontVariantNumeric: "tabular-nums",
            "& th": { fontSize: 11, fontWeight: 600, color: "text.secondary", px: 0.7, py: 0.8, position: "sticky", top: 0, zIndex: 1, bgcolor: "background.paper", textAlign: "center" },
            "& td": { px: 0.65, py: 0.8, borderTop: "1px solid", borderColor: "divider", textAlign: "center", fontSize: 13 },
            "& th:first-of-type, & td:first-of-type": { textAlign: "left", pl: 1 },
            "& tbody tr:hover": { bgcolor: "action.hover" },
          }}>
            <colgroup>{saves ? <><col style={{ width: "34%" }} /><col style={{ width: "29%" }} /><col style={{ width: "15%" }} /><col style={{ width: "22%" }} /></> : <><col style={{ width: showHealth ? "43%" : "70%" }} /><col style={{ width: showHealth ? "21%" : "30%" }} />{showHealth && <col style={{ width: "36%" }} />}</>}</colgroup>
            <thead><tr><th>Цель</th>{saves ? <><th>Кости</th><th>Итог</th><th>Результат</th></> : <><th>{undo ? "Возврат" : "Урон"}</th>{showHealth && <th>Хиты</th>}</>}</tr></thead>
            <tbody>{combat.rows.map((row, index) => <tr key={index}>
              <td><Typography fontSize={12.5} fontWeight={650} sx={{ overflowWrap: "anywhere", lineHeight: 1.3 }}>{row.name}</Typography></td>
              {saves ? <>
                <td><SaveDice row={row} /></td>
                <td><Typography fontSize={17} fontWeight={800}>{row.total}</Typography></td>
                <td><Box component="span" sx={{ display: "inline-flex", borderRadius: "6px", px: 0.65, py: 0.35,
                  fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", color: row.success ? "success.main" : "error.main",
                  bgcolor: theme => alpha(theme.palette[row.success ? "success" : "error"].main, 0.14) }}>{row.success ? "✓ Успех" : "× Провал"}</Box></td>
              </> : <>
                <td><Typography fontSize={17} fontWeight={800} color={row.damage ? `${accent}.main` : "text.secondary"}>{row.damage === 0 ? "0" : `${undo ? "+" : "−"}${row.damage}`}</Typography></td>
                {showHealth && <td>{row.health ? <Stack gap={0.1}>
                  <Typography fontSize={13} fontWeight={700}>{row.health.hpBefore} → {row.health.hpAfter}</Typography>
                  {row.health.tempBefore !== row.health.tempAfter && <Typography fontSize={10} color="text.secondary">Врем. {row.health.tempBefore} → {row.health.tempAfter}</Typography>}
                </Stack> : "—"}</td>}
              </>}
            </tr>)}</tbody>
          </Box>
        </Box>
      </Box>
    </Box>
  </Paper>;
});
