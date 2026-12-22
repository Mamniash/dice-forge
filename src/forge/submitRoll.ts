import OBR from "@owlbear-rodeo/sdk";
import { getPluginId } from "../plugin/getPluginId";
import { ROLL, RollTarget } from "./bridge";
import { parseNotation } from "./notation";

export const MANUAL_SOURCE = getPluginId("formula");

export async function submitRoll(rollId: string, diceNotation: string, rollTarget: RollTarget, source = MANUAL_SOURCE) {
  parseNotation(diceNotation);
  const [playerId, playerName, role] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.player.getRole()]);
  await OBR.broadcast.sendMessage(ROLL, { rollId, playerId, playerName, rollTarget, diceNotation, showResults: true, source, timestamp: Date.now() },
    { destination: rollTarget === "gm_only" ? "ALL" : "LOCAL" });
  return role;
}
