import assert from "node:assert/strict";
import test from "node:test";
import { HistoryEntry, isHistoryEntry, mergeHistory } from "../src/forge/history";

const entry = (id: string, timestamp: number): HistoryEntry => ({ id, name: "Player", notation: "2d20kh1+5", total: 17,
  summary: "2d20kh1+5 [(2), 12] = 17", target: "everyone", timestamp });

test("the history keeps a single entry per roll and the most recent 100 results", () => {
  const entries = Array.from({ length: 100 }, (_, index) => entry(String(index), index));
  const latest = mergeHistory(entries, entry("99", 101));
  assert.equal(latest.length, 100);
  assert.equal(latest[0].timestamp, 101);
  assert.equal(latest.filter(item => item.id === "99").length, 1);
  assert.equal(mergeHistory(latest, entry("new", 102)).at(-1)?.id, "1");
});

test("only well-formed history entries are accepted from the room", () => {
  assert.ok(isHistoryEntry(entry("one", 1)));
  assert.equal(isHistoryEntry({ ...entry("one", 1), total: Infinity }), false);
  assert.equal(isHistoryEntry({ ...entry("one", 1), target: "unknown" }), false);
});
