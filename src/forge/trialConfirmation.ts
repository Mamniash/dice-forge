import { applyEffect, resolveSaveEffect, syncHeroConditions } from "./conditions";
import type { HistoryEntry } from "./history";
import { forge, health, stat } from "./trialRules";

// Check cards display the d20 total, which must never be treated as damage.
export function applyTrial(metadata: Record<string, unknown>, entry: HistoryEntry) {
  const trial = entry.trial;
  if (!trial || trial.applied || entry.action?.decision) return 0;
  const check = entry.action?.kind === "save" || entry.action?.kind === "attack";
  const amount = entry.action?.damage?.total ?? (check ? 0 : entry.total);
  if (!Number.isSafeInteger(amount) || amount < 0) throw Error("Проверь значение урона");
  if (amount > 0) {
    if (stat(metadata[forge + "Z005"]) !== trial.hp || stat(metadata[forge + "Z042"] ?? 0) !== trial.temp) {
      throw Error("Хиты изменились. Проверь урон вручную");
    }
    const next = health(trial.hp, trial.temp, amount);
    metadata[forge + "Z005"] = next.hp;
    metadata[forge + "Z042"] = next.temp;
    syncHeroConditions(metadata, trial.hp);
  }
  if (!trial.effect) return amount;
  if (trial.removeEffect && trial.effectSource) {
    resolveSaveEffect(metadata, trial.effect, trial.effectSource, true, true);
  } else if (!trial.removeEffect) {
    applyEffect(metadata, trial.effect, trial.effectSource ?? entry.id);
  }
  return amount;
}
