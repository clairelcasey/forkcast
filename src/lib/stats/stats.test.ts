import { describe, expect, it } from "vitest";
import {
  computeStats,
  percentile,
  type StatsCall,
  type StatsLog,
} from "./stats";

const log = (over: Partial<StatsLog>): StatsLog => ({
  id: crypto.randomUUID(),
  logged_at: "2026-12-01T12:00:00Z",
  input_text: "fake meal",
  source: "manual",
  calories: 500,
  protein_g: 30,
  parsed_source: null,
  parsed_calories: null,
  parsed_protein_g: null,
  edited: null,
  parse_ms: null,
  ...over,
});

const call = (over: Partial<StatsCall>): StatsCall => ({
  cost_usd: 0.001,
  latency_ms: 800,
  cache_hit: false,
  error: null,
  ...over,
});

const aiCard = (over: Partial<StatsLog>) =>
  log({
    source: "ai",
    parsed_source: "ai",
    parsed_calories: 500,
    parsed_protein_g: 30,
    edited: false,
    parse_ms: 3000,
    ...over,
  });

describe("percentile", () => {
  it("uses nearest rank", () => {
    const xs = [5, 1, 4, 2, 3, 6, 7, 8, 9, 10];
    expect(percentile(xs, 50)).toBe(5);
    expect(percentile(xs, 95)).toBe(10);
    expect(percentile([42], 95)).toBe(42);
    expect(percentile([], 50)).toBeNull();
  });
});

describe("computeStats", () => {
  it("is empty-safe", () => {
    const s = computeStats([], []);
    expect(s.costPerLog).toBeNull();
    expect(s.cacheHitRate.rate).toBeNull();
    expect(s.editRate.ai.rate).toBeNull();
    expect(s.cardLatency.ai.p50).toBeNull();
    expect(s.candidates).toEqual([]);
  });

  it("computes cost per log over every log", () => {
    const s = computeStats(
      [aiCard({}), log({ source: "cache" }), log({}), log({})],
      [call({ cost_usd: 0.002 }), call({ cost_usd: 0.006 })],
    );
    expect(s.calls.costUsd).toBeCloseTo(0.008);
    expect(s.costPerLog).toBeCloseTo(0.002);
    expect(s.cacheHitRate).toEqual({ count: 1, total: 4, rate: 0.25 });
  });

  it("counts errors and prompt-cache reads", () => {
    const s = computeStats(
      [],
      [call({ cache_hit: true }), call({}), call({ error: "timeout" })],
    );
    expect(s.calls).toMatchObject({ total: 3, errors: 1 });
    expect(s.promptCacheShare.rate).toBeCloseTo(1 / 3);
  });

  it("splits the edit rate by card source; manual and one-tap logs don't count", () => {
    const s = computeStats(
      [
        aiCard({ edited: true }),
        aiCard({}),
        aiCard({ source: "manual", edited: true }), // switched to manual
        log({
          source: "cache",
          parsed_source: "cache",
          parsed_calories: 500,
          parsed_protein_g: 30,
          edited: false,
        }),
        log({ source: "cache" }), // one-tap "Log again": no card
        log({}),
      ],
      [],
    );
    expect(s.editRate.ai).toEqual({ count: 2, total: 3, rate: 2 / 3 });
    expect(s.editRate.cache).toEqual({ count: 0, total: 1, rate: 0 });
  });

  it("lists heavily edited cards as candidates, biggest change first", () => {
    const s = computeStats(
      [
        aiCard({ id: "small", edited: true, calories: 600 }), // +20%
        aiCard({ id: "big", edited: true, calories: 1000 }), // +100%
        aiCard({ id: "mid", edited: true, calories: 300 }), // -40%
        aiCard({ id: "unedited", calories: 1000 }),
      ],
      [],
    );
    expect(s.candidates.map((c) => c.id)).toEqual(["big", "mid"]);
    expect(s.candidates[1]).toMatchObject({
      parsed: { calories: 500, protein_g: 30 },
      saved: { calories: 300, protein_g: 30 },
      change: 0.4,
    });
  });

  it("reports card and call latency", () => {
    const s = computeStats(
      [
        aiCard({ parse_ms: 2000 }),
        aiCard({ parse_ms: 4000 }),
        aiCard({ parse_ms: null }),
      ],
      [call({ latency_ms: 700 }), call({ latency_ms: null })],
    );
    expect(s.cardLatency.ai).toEqual({ n: 2, p50: 2000, p95: 4000 });
    expect(s.callLatency).toEqual({ n: 1, p50: 700, p95: 700 });
  });
});
