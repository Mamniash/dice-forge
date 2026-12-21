import assert from "node:assert/strict";
import test from "node:test";
import { registerBridge, READY, VALIDATE, ROLL, Destination, PlayerIdentity, Transport } from "../src/forge/bridge";
import { evaluateNotation } from "../src/forge/notation";

function room() {
  const identities: PlayerIdentity[] = [
    { id: "gm", connectionId: "g", name: "GM", role: "GM" },
    { id: "player", connectionId: "p", name: "Player", role: "PLAYER" },
    { id: "second", connectionId: "s", name: "Second", role: "PLAYER" },
  ];
  const listeners = new Map<string, Set<(event: { connectionId: string; data: unknown }) => void>>();
  const sends: { sender: string; channel: string; data: any; destination: Destination }[] = [];
  const rolls: string[] = [];
  const privateGms: string[] = [];
  function transport(identity: PlayerIdentity): Transport {
    return {
      on(channel, handler) {
        const key = identity.connectionId + ":" + channel;
        const set = listeners.get(key) ?? new Set(); set.add(handler); listeners.set(key, set);
        return () => set.delete(handler);
      },
      async send(channel, data, destination) {
        sends.push({ sender: identity.connectionId, channel, data, destination });
        for (const p of identities) {
          if (destination === "LOCAL" && p.connectionId !== identity.connectionId) continue;
          if (destination === "REMOTE" && p.connectionId === identity.connectionId) continue;
          for (const listener of listeners.get(p.connectionId + ":" + channel) ?? []) listener({ connectionId: identity.connectionId, data });
        }
      },
      async players() { return identities; },
    };
  }
  const stops = identities.map(identity => registerBridge({
    identity, transport: transport(identity),
    async perform(plan, request) {
      rolls.push(identity.connectionId);
      return evaluateNotation(plan, request.rollId, Object.fromEntries(plan.physical.map(d => [d.id, 10])));
    },
    async deliverToGm(_request, _response, gms) { privateGms.push(...gms.map(g => g.connectionId)); },
  }));
  const flush = () => new Promise(resolve => setTimeout(resolve, 10));
  const request = (rollTarget: string, rollId = "roll") => ({ rollId, playerId: "player", playerName: "Player", source: "local.forge-combat", diceNotation: "1d20#FC0+2", rollTarget, timestamp: 123, showResults: false });
  return { sends, rolls, privateGms, gm: transport(identities[0]), player: transport(identities[1]), second: transport(identities[2]), request, flush, close: () => stops.forEach(stop => stop()) };
}

test("Dice+ readiness and validation work on the same local channel", async () => {
  const r = room();
  await r.player.send(READY, { requestId: "r", timestamp: 1 }, "LOCAL");
  await r.player.send(VALIDATE, { requestId: "v", notation: "2d20kh1+5" }, "LOCAL");
  await r.flush();
  assert.ok(r.sends.some(s => s.channel === READY && s.data.ready === true && s.data.requestId === "r" && s.destination === "LOCAL"));
  assert.ok(r.sends.some(s => s.channel === VALIDATE && s.data.valid === true && s.data.requestId === "v"));
  assert.equal(r.rolls.length, 0); r.close();
});

test("everyone: one authoritative roll and the exact Helper response", async () => {
  const r = room();
  await r.player.send(ROLL, r.request("everyone"), "ALL");
  await r.player.send(ROLL, r.request("everyone"), "ALL");
  await r.flush();
  assert.deepEqual(r.rolls, ["p"]);
  const result = r.sends.find(s => s.channel === "local.forge-combat/roll-result")!;
  assert.equal(result.destination, "ALL");
  assert.equal(result.data.rollId, "roll");
  assert.equal(result.data.playerId, "player");
  assert.equal(result.data.result.totalValue, 12);
  assert.equal(result.data.result.groups[0].total, 10);
  assert.equal(result.data.result.groups[0].description, "FC0"); r.close();
});

test("self, dm and gm_only keep results off the public broadcast", async () => {
  for (const target of ["self", "dm", "gm_only"]) {
    const r = room();
    await r.player.send(ROLL, r.request(target), "ALL"); await r.flush();
    assert.deepEqual(r.rolls, [target === "gm_only" ? "g" : "p"]);
    const result = r.sends.find(s => s.channel.endsWith("/roll-result"))!;
    assert.equal(result.destination, "LOCAL");
    assert.equal(result.sender, target === "gm_only" ? "g" : "p");
    assert.deepEqual(r.privateGms, target === "dm" ? ["g"] : []); r.close();
  }
});

test("an invalid or spoofed request does not roll", async () => {
  const r = room();
  await r.second.send(ROLL, r.request("everyone"), "ALL");
  await r.player.send(ROLL, { ...r.request("self", "invalid"), diceNotation: "bad" }, "ALL");
  await r.flush(); assert.deepEqual(r.rolls, []);
  assert.ok(r.sends.some(s => s.channel.endsWith("/roll-error") && s.data.rollId === "invalid"));
  r.close();
});
