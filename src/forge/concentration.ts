import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { readConditions, removeCondition } from "./conditions";
import { concentrationCheck } from "./concentrationRules";
import { entryFromResult, type HistoryEntry } from "./history";
import { forge } from "./trialRules";
import type { RollRequest } from "./bridge";
import type { Perform } from "./trial";

export const concentrationChannel = getPluginId("concentration");
export interface DamageEvent {
  id: string;
  targetId: string;
  amount: number;
  target: RollRequest["rollTarget"];
}

export async function runConcentration(event: DamageEvent, perform: Perform, publish: (entry: HistoryEntry) => void) {
  const [token] = await OBR.scene.items.getItems([event.targetId]);
  if (!token) return;
  const check = concentrationCheck(token.metadata, event.amount);
  if (!check) return;
  const name = String(token.metadata[forge + "name"] || token.name);
  const sources = readConditions(token.metadata).concentration;
  const result = check === "lost" ? undefined : await perform(check.plan, {
    rollId: event.id, playerId: OBR.player.id, playerName: name, source: concentrationChannel,
    diceNotation: check.plan.notation, rollTarget: event.target, timestamp: Date.now(), showResults: false,
  }, "check");
  const success = check !== "lost" && !!result && result.totalValue >= check.dc;
  if (!success) {
    await OBR.scene.items.updateItems([event.targetId], ([item]) => {
      if (item && JSON.stringify(readConditions(item.metadata).concentration) === JSON.stringify(sources)) {
        removeCondition(item.metadata, "concentration");
      }
    });
  }
  const action: HistoryEntry["action"] = {
    kind: "concentration", status: success ? "Успех" : result ? "Провал" : "Прервана",
    dc: check === "lost" ? undefined : check.dc,
  };
  if (result) {
    publish({ ...entryFromResult(result, name, event.target), actionTarget: name, action });
  } else {
    publish({ id: event.id, name, target: event.target, timestamp: Date.now(), notation: "",
      total: 0, summary: action.status, actionTarget: name, action });
  }
}
