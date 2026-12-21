import OBR, { Player } from "@owlbear-rodeo/sdk";
import type { PlayerIdentity, RollResponse } from "./bridge";
import { getPluginId } from "../plugin/getPluginId";
import { base64ToBytes, bytesToBase64, VisualMessage } from "./visual";

const KEY = getPluginId("private-public-key");
const CHANNEL = getPluginId("private-roll");
type PrivatePayload = { source: string; response: RollResponse; visual?: VisualMessage };

export async function createPrivateRelay(identity: PlayerIdentity, receive: (payload: PrivatePayload) => void) {
  const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  const publicKey = await crypto.subtle.exportKey("jwk", keys.publicKey);
  await OBR.player.setMetadata({ [KEY]: publicKey });

  async function keyFor(jwk: JsonWebKey | undefined) {
    if (!jwk) throw new Error("У мастера ещё не инициализирован приватный канал Dice Forge");
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return crypto.subtle.deriveKey({ name: "ECDH", public: publicKey }, keys.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  const off = OBR.broadcast.onMessage(CHANNEL, async ({ data, connectionId }) => {
    if (identity.role !== "GM" || !data || typeof data !== "object") return;
    const message = data as { to?: string; iv?: string; ciphertext?: string };
    if (message.to !== identity.connectionId || typeof message.iv !== "string" || typeof message.ciphertext !== "string") return;
    try {
      const sender = (await OBR.party.getPlayers()).find(p => p.connectionId === connectionId);
      if (!sender) return;
      const key = await keyFor(sender.metadata[KEY] as JsonWebKey | undefined);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(message.iv) }, key, base64ToBytes(message.ciphertext));
      const payload = JSON.parse(new TextDecoder().decode(plaintext)) as PrivatePayload;
      if (payload.response.playerId !== sender.id || payload.response.rollTarget !== "dm" || !payload.source) return;
      receive(payload);
      await OBR.broadcast.sendMessage(`${payload.source}/roll-result`, payload.response, { destination: "LOCAL" });
    } catch (error) { console.error("Dice Forge private roll", error); }
  });
  return {
    async send(payload: PrivatePayload, gms: PlayerIdentity[]) {
      const players = await OBR.party.getPlayers();
      for (const gm of gms) {
        const player = players.find(p => p.connectionId === gm.connectionId && p.role === "GM") as Player | undefined;
        const key = await keyFor(player?.metadata[KEY] as JsonWebKey | undefined);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
        await OBR.broadcast.sendMessage(CHANNEL, { to: gm.connectionId, iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) }, { destination: "ALL" });
      }
    },
    close: off,
  };
}
