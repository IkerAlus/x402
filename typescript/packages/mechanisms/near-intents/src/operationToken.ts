import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalJson } from "./canonicalJson";
import type { DestinationTerms } from "./types";

const DOMAIN = "x402:exact:near-intents:operation-token:1";
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const EXPIRY_PATTERN = /^[1-9]\d{0,11}$/;
const MIN_KEY_BYTES = 32;

export interface TokenKeys {
  /**
   * Secrets by key id, at least 32 bytes each. A key must stay here while any token issued
   * with it is unexpired.
   */
  keys: Record<string, string | Uint8Array>;
  /** Key id used for newly issued tokens. */
  activeKeyId: string;
}

/**
 * The quoted terms an operation token binds. `network`, `payTo`, `depositMemo` and `asset`
 * are in the canonical encodings of the origin network's `transaction-proof` binding.
 */
export interface OperationTokenBinding {
  /** CAIP-2 origin network. */
  network: string;
  /** The deposit address. */
  payTo: string;
  depositMemo?: string;
  asset: string;
  /** The quoted amount, in base units. */
  amount: string;
  /** `extra.requestHash`, when the requirements carry a request binding. */
  requestHash?: string;
  /** `resource.url` of the payment payload. */
  resource: string;
  destination: DestinationTerms;
}

/**
 * The canonical JSON text the MAC is computed over: the binding object with its ten members.
 *
 * @param binding - Quoted terms
 * @param expiry - Unix time in seconds
 * @returns `JCS(binding)`
 */
export function operationTokenBindingJson(binding: OperationTokenBinding, expiry: number): string {
  const { network, asset, amount, recipient } = binding.destination;
  return canonicalJson({
    domain: DOMAIN,
    network: binding.network,
    payTo: binding.payTo,
    depositMemo: binding.depositMemo ?? "",
    asset: binding.asset,
    amount: binding.amount,
    requestHash: binding.requestHash ?? "",
    resource: binding.resource,
    destination: { network, asset, amount, recipient },
    expiry: String(expiry),
  });
}

/**
 * Issues `<keyId>.<expiry>.<mac>` with the active key.
 *
 * @param keys - Facilitator key set
 * @param binding - Quoted terms to bind
 * @param expiry - Unix time in seconds up to which the token is accepted
 * @returns The operation token
 */
export function issueOperationToken(
  keys: TokenKeys,
  binding: OperationTokenBinding,
  expiry: number,
): string {
  const key = keys.keys[keys.activeKeyId];
  if (!KEY_ID_PATTERN.test(keys.activeKeyId) || !isUsableKey(key)) {
    throw new Error(
      `near-intents: active token key "${keys.activeKeyId}" is missing, shorter than ${MIN_KEY_BYTES} bytes, or has an invalid id`,
    );
  }
  if (!Number.isInteger(expiry) || !EXPIRY_PATTERN.test(String(expiry))) {
    throw new Error("near-intents: token expiry must be a positive integer of unix seconds");
  }
  return encode(keys.activeKeyId, key, binding, expiry);
}

/**
 * Verifies a presented token: known key id, `now <= expiry`, and a constant-time match
 * against the exact string this facilitator would issue for the binding, so no alternative
 * encoding of the same MAC verifies.
 *
 * @param keys - Facilitator key set
 * @param token - Token presented in the quoted entry
 * @param binding - Quoted terms the token must bind
 * @param nowSeconds - Current unix time in seconds
 * @returns The token's expiry when it verifies, `undefined` otherwise
 */
export function verifyOperationToken(
  keys: TokenKeys,
  token: string,
  binding: OperationTokenBinding,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): number | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return undefined;
  }
  const [keyId, expiryText] = parts;
  if (!KEY_ID_PATTERN.test(keyId) || !EXPIRY_PATTERN.test(expiryText)) {
    return undefined;
  }
  const expiry = Number(expiryText);
  const key = keys.keys[keyId];
  if (!(nowSeconds <= expiry) || !isUsableKey(key)) {
    return undefined;
  }
  let expected: Buffer;
  try {
    expected = Buffer.from(encode(keyId, key, binding, expiry));
  } catch {
    return undefined;
  }
  const presented = Buffer.from(token);
  const matches = presented.length === expected.length && timingSafeEqual(presented, expected);
  return matches ? expiry : undefined;
}

/**
 * Whether a configured secret can key the MAC: a string or bytes of at least 32 bytes.
 *
 * @param key - Value found in the key set
 * @returns Whether the key is usable
 */
function isUsableKey(key: unknown): key is string | Uint8Array {
  return (
    (typeof key === "string" || key instanceof Uint8Array) &&
    Buffer.byteLength(key) >= MIN_KEY_BYTES
  );
}

/**
 * Builds the canonical token string for a key.
 *
 * @param keyId - Key id
 * @param key - Secret
 * @param binding - Quoted terms
 * @param expiry - Unix time in seconds
 * @returns `<keyId>.<expiry>.<mac>` with an unpadded base64url MAC
 */
function encode(
  keyId: string,
  key: string | Uint8Array,
  binding: OperationTokenBinding,
  expiry: number,
): string {
  const mac = createHmac("sha256", key)
    .update(operationTokenBindingJson(binding, expiry), "utf8")
    .digest("base64url");
  return `${keyId}.${expiry}.${mac}`;
}
