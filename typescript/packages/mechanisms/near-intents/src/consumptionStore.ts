import { DEFAULT_SKEW_SECONDS } from "./constants";

export type ClaimResult = "claimed" | "duplicate" | "expired";

/**
 * The facilitator's only state: one key per redeemed instrument, inserted by the claim at the
 * end of a successful settlement.
 *
 * Implementations MUST be restart-durable and shared by every facilitator instance that
 * settles for the same deposit addresses. `claim` MUST be atomic: it checks the expiry and
 * inserts the key in one step, so of any number of concurrent claims of one key exactly one
 * returns `claimed`. A claimed key MUST be kept until at least its expiry plus the clock-skew
 * allowance; a store that checks the expiry against a clock other than its own adds a margin
 * for the write timeout and the skew between its callers.
 */
export interface ConsumptionStore {
  /**
   * Claims a consumption key.
   *
   * @param key - Consumption key of the instrument
   * @param expiry - Unix time in seconds up to which the instrument's credential is accepted
   * @returns `claimed` when this call inserted the key, `duplicate` when it exists, `expired`
   *   when the credential's window has passed
   */
  claim(key: string, expiry: number): Promise<ClaimResult>;
}

const CLAIM_SCRIPT = `
local now = tonumber(redis.call("TIME")[1])
local expiry = tonumber(ARGV[1])
if now > expiry then
  return "expired"
end
if redis.call("SET", KEYS[1], "1", "NX", "EXAT", expiry + tonumber(ARGV[2])) then
  return "claimed"
end
return "duplicate"
`;

const DEFAULT_KEY_PREFIX = "x402:near-intents:consumed";

/** The Redis client method the store uses, in the node-redis call shape. */
export interface RedisConsumptionStoreClient {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}

export interface RedisConsumptionStoreOptions {
  client: RedisConsumptionStoreClient;
  /** Prefix of every stored key. Defaults to `x402:near-intents:consumed`. */
  keyPrefix?: string;
  /** Whole seconds a key is kept past its expiry. Defaults to 60. */
  skewSeconds?: number;
}

/**
 * Redis-backed {@link ConsumptionStore}. One script reads the Redis clock, rejects an expired
 * credential and inserts the key with `SET NX`, so the window is enforced atomically against
 * the store's clock. Requires Redis 6.2 or later.
 *
 * Every key carries an expiry time, so the Redis deployment must run with
 * `maxmemory-policy noeviction` and with persistence that survives a restart or a failover.
 * A consumed key that is evicted or lost can be redeemed again while its credential is valid.
 *
 * @param options - Redis client, key prefix and skew allowance
 * @returns The store
 */
export function createRedisConsumptionStore(
  options: RedisConsumptionStoreOptions,
): ConsumptionStore {
  const keyPrefix = options.keyPrefix ?? DEFAULT_KEY_PREFIX;
  const skewSeconds = options.skewSeconds ?? DEFAULT_SKEW_SECONDS;
  if (!Number.isInteger(skewSeconds) || skewSeconds < 0) {
    throw new Error("near-intents: skewSeconds must be a non-negative integer");
  }
  return {
    async claim(key, expiry) {
      const reply = String(
        await options.client.eval(CLAIM_SCRIPT, {
          keys: [`${keyPrefix}:${key}`],
          arguments: [String(expiry), String(skewSeconds)],
        }),
      );
      if (reply === "claimed" || reply === "duplicate" || reply === "expired") {
        return reply;
      }
      throw new Error(`near-intents: unexpected consumption store reply: ${reply}`);
    },
  };
}

/**
 * Per-process {@link ConsumptionStore} for tests and local development. It is not compliant:
 * it loses every key on restart and cannot be shared between instances.
 */
export class InMemoryConsumptionStore implements ConsumptionStore {
  private readonly keys = new Map<string, number>();

  /**
   * Creates the store.
   *
   * @param retainSeconds - Seconds a key is kept past its expiry
   */
  constructor(private readonly retainSeconds: number = 2 * DEFAULT_SKEW_SECONDS) {}

  /**
   * Claims a consumption key against the process clock.
   *
   * @param key - Consumption key of the instrument
   * @param expiry - Unix time in seconds up to which the credential is accepted
   * @returns The claim result
   */
  async claim(key: string, expiry: number): Promise<ClaimResult> {
    const now = Math.floor(Date.now() / 1000);
    for (const [stored, retainUntil] of this.keys) {
      if (retainUntil < now) {
        this.keys.delete(stored);
      }
    }
    if (!(now <= expiry)) {
      return "expired";
    }
    if (this.keys.has(key)) {
      return "duplicate";
    }
    this.keys.set(key, expiry + this.retainSeconds);
    return "claimed";
  }
}
