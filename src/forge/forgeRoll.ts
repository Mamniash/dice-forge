import type { Item } from "@owlbear-rodeo/sdk";
import { exhaustionPenalty, readConditions } from "./conditions";
import { withD20Dice, type RollPlan } from "./notation";
import { actionNotation, forge } from "./trialRules";

const normalize = (text: string) => text.normalize("NFKC").replace(/[\s\u200B-\u200D\u2060]/g, "").toLowerCase();

export function withRollConditions(plan: RollPlan, metadata?: Record<string, unknown>, attackOrSave = true) {
  const d20Penalty = metadata ? exhaustionPenalty(metadata) : 0;
  const adjusted = d20Penalty ? { ...plan, d20Penalty } : plan;
  if (!metadata || !attackOrSave) return adjusted;
  const state = readConditions(metadata);
  return withD20Dice(adjusted, Boolean(state.blessed), Boolean(state.cursed));
}

export function actorMetadata(items: Item[], actor: string, selected: string[], notation: string) {
  const tokens = items.filter(item => item.layer === "CHARACTER" && item.metadata[forge + "name"]);
  const named = tokens.filter(item => normalize(String(item.metadata[forge + "name"])) === normalize(actor));
  const candidates = named.length ? named : tokens;
  if (named.length === 1) return named[0].metadata;
  const chosen = candidates.filter(item => selected.includes(item.id));
  const formula = normalize(actionNotation(notation));
  const matches = candidates.filter(item => {
    const actions = item.metadata[forge + "Z035"];
    return Array.isArray(actions) && actions.some(action => typeof action?.description === "string" &&
      [...action.description.matchAll(/\[([^\]]+)\]/g)].some(([, text]) => normalize(actionNotation(text)) === formula));
  });
  const selectedMatches = matches.filter(item => selected.includes(item.id));
  if (selectedMatches.length === 1) return selectedMatches[0].metadata;
  if (matches.length === 1) return matches[0].metadata;
  if (chosen.length === 1 && (named.length || !matches.length)) return chosen[0].metadata;
  // Identical units with the same penalty can be resolved without guessing an individual.
  const possible = matches.length ? matches : named;
  if (!possible.length) return;
  const modifiers = (item: Item) => {
    const state = readConditions(item.metadata);
    return [exhaustionPenalty(item.metadata), !!state.blessed, !!state.cursed].join("/");
  };
  if (possible.some(item => modifiers(item) !== modifiers(possible[0]))) {
    throw Error("Выдели бросающего на карте, чтобы учесть его состояния");
  }
  return possible[0].metadata;
}
