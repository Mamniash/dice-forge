import type { Item } from "@owlbear-rodeo/sdk";
import { exhaustionPenalty } from "./conditions";
import type { RollPlan } from "./notation";
import { actionNotation, forge } from "./trialRules";

const normalize = (text: string) => text.normalize("NFKC").replace(/[\s\u200B-\u200D\u2060]/g, "").toLowerCase();

export function withExhaustion(plan: RollPlan, metadata?: Record<string, unknown>) {
  const d20Penalty = metadata ? exhaustionPenalty(metadata) : 0;
  return d20Penalty ? { ...plan, d20Penalty } : plan;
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
  const penalty = exhaustionPenalty(possible[0].metadata);
  if (possible.some(item => exhaustionPenalty(item.metadata) !== penalty)) {
    throw Error("Выдели бросающего на карте, чтобы учесть его истощение");
  }
  return possible[0].metadata;
}
