import { readConditions } from "./conditions";
import { withRollConditions } from "./forgeRoll";
import { parseNotation } from "./notation";
import { saveModifier, forge, stat } from "./trialRules";

export function concentrationDC(amount: number) {
  return Math.min(30, Math.max(10, Math.floor(amount / 2)));
}

export function concentrationCheck(metadata: Record<string, unknown>, amount: number) {
  const state = readConditions(metadata);
  if (!state.concentration || amount <= 0) return;
  if (stat(metadata[forge + "Z005"]) === 0 || state.unconscious || state.incapacitated ||
      state.paralyzed || state.petrified || state.stunned) return "lost";
  const dc = concentrationDC(amount);
  const con = saveModifier("ТЕЛ", metadata) ?? 0;
  const notation = "1d20" + (con < 0 ? "" : "+") + con;
  return { dc, plan: withRollConditions(parseNotation(notation), metadata) };
}
