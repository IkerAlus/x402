import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRedisConsumptionStore, InMemoryConsumptionStore } from "../../src/consumptionStore";

const KEY = "eip155:42161:0x76b4c56085ed136a8744d52be956396624a730e8";
const NOW = 1_790_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW * 1000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("InMemoryConsumptionStore", () => {
  it("lets exactly one of several concurrent claims insert the key", async () => {
    const store = new InMemoryConsumptionStore();
    const results = await Promise.all([1, 2, 3].map(() => store.claim(KEY, NOW + 600)));
    expect(results.filter(result => result === "claimed")).toHaveLength(1);
    expect(results.filter(result => result === "duplicate")).toHaveLength(2);
    expect(await store.claim(`${KEY}:777`, NOW + 600)).toBe("claimed");
  });

  it("accepts a claim through the expiry, inclusive, and rejects it afterwards", async () => {
    const store = new InMemoryConsumptionStore();
    expect(await store.claim("at-expiry", NOW)).toBe("claimed");
    expect(await store.claim("past-expiry", NOW - 1)).toBe("expired");
    expect(await store.claim("past-expiry", NOW - 1)).toBe("expired");
    expect(await store.claim("no-expiry", Number.NaN)).toBe("expired");
  });

  it("keeps a key past its expiry, and an expired credential cannot reclaim a dropped key", async () => {
    const store = new InMemoryConsumptionStore(120);
    expect(await store.claim(KEY, NOW + 600)).toBe("claimed");
    vi.setSystemTime((NOW + 600) * 1000);
    expect(await store.claim(KEY, NOW + 600)).toBe("duplicate");
    vi.setSystemTime((NOW + 600 + 121) * 1000);
    expect(await store.claim(KEY, NOW + 600)).toBe("expired");
  });
});

/**
 * A Redis stand-in that applies the claim script's semantics against its own clock.
 *
 * @param clock - Clock of the fake server
 * @param clock.now - Current unix time of the fake server, in seconds
 * @returns The fake client, the calls it received and its keys with their expiry times
 */
function createFakeRedis(clock: { now: number }) {
  const stored = new Map<string, number>();
  const calls: { script: string; keys: string[]; arguments: string[] }[] = [];
  return {
    calls,
    stored,
    client: {
      async eval(script: string, options: { keys: string[]; arguments: string[] }) {
        calls.push({ script, ...options });
        const [expiry, skew] = options.arguments.map(Number);
        if (clock.now > expiry) {
          return "expired";
        }
        if (stored.has(options.keys[0])) {
          return "duplicate";
        }
        stored.set(options.keys[0], expiry + skew);
        return "claimed";
      },
    },
  };
}

describe("createRedisConsumptionStore", () => {
  it("claims through one script that reads the server clock and inserts with SET NX", async () => {
    const redis = createFakeRedis({ now: NOW });
    const store = createRedisConsumptionStore({ client: redis.client });
    expect(await store.claim(KEY, NOW + 600)).toBe("claimed");
    expect(await store.claim(KEY, NOW + 600)).toBe("duplicate");
    expect(redis.calls[0].keys).toEqual([`x402:near-intents:consumed:${KEY}`]);
    expect(redis.calls[0].arguments).toEqual([String(NOW + 600), "60"]);
    expect(redis.stored.get(`x402:near-intents:consumed:${KEY}`)).toBe(NOW + 660);
    const { script } = redis.calls[0];
    expect(script).toContain('redis.call("TIME")');
    expect(script).toMatch(/redis\.call\("SET", KEYS\[1\], "1", "NX", "EXAT"/);
  });

  it("enforces the expiry against the store's clock, not the caller's", async () => {
    const clock = { now: NOW };
    const redis = createFakeRedis(clock);
    const store = createRedisConsumptionStore({ client: redis.client, skewSeconds: 5 });
    clock.now = NOW + 601;
    expect(await store.claim(KEY, NOW + 600)).toBe("expired");
    clock.now = NOW + 600;
    expect(await store.claim(KEY, NOW + 600)).toBe("claimed");
    expect(redis.calls[1].arguments).toEqual([String(NOW + 600), "5"]);
  });

  it("uses the configured key prefix", async () => {
    const redis = createFakeRedis({ now: NOW });
    const store = createRedisConsumptionStore({ client: redis.client, keyPrefix: "facilitator-a" });
    await store.claim(KEY, NOW + 600);
    expect(redis.calls[0].keys).toEqual([`facilitator-a:${KEY}`]);
  });

  it("accepts a reply delivered as bytes and rejects any other reply", async () => {
    for (const result of ["claimed", "duplicate", "expired"]) {
      const store = createRedisConsumptionStore({
        client: { eval: async () => Buffer.from(result) },
      });
      expect(await store.claim(KEY, NOW + 600)).toBe(result);
    }
    for (const reply of [1, null, "OK", Buffer.from("claimed!")]) {
      const store = createRedisConsumptionStore({ client: { eval: async () => reply } });
      await expect(store.claim(KEY, NOW + 600)).rejects.toThrow(/unexpected consumption store/);
    }
  });

  it("refuses a skew that would drop a key before its credential expires", () => {
    const { client } = createFakeRedis({ now: NOW });
    for (const skewSeconds of [-1, 1.5, Number.NaN]) {
      expect(() => createRedisConsumptionStore({ client, skewSeconds })).toThrow(
        /non-negative integer/,
      );
    }
    expect(() => createRedisConsumptionStore({ client, skewSeconds: 0 })).not.toThrow();
  });
});
