import { describe, expect, it } from "vitest";
import {
  issueOperationToken,
  operationTokenBindingJson,
  verifyOperationToken,
} from "../../src/operationToken";
import type { OperationTokenBinding, TokenKeys } from "../../src/operationToken";
import { consumptionKey } from "../../src/utils";

const KEY = "x402-near-intents-test-key-000000";
const keys: TokenKeys = { keys: { k1: KEY }, activeKeyId: "k1" };
const expiry = 1790331300;
const binding: OperationTokenBinding = {
  network: "eip155:42161",
  payTo: "0x76b4c56085ed136a8744d52be956396624a730e8",
  asset: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
  amount: "1005000",
  resource: "https://api.example.com/premium-data",
  destination: {
    network: "eip155:8453",
    asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    amount: "1000000",
    recipient: "0x3333333333333333333333333333333333333333",
  },
};
// Illustrative: no merged network binding defines a memo instrument yet.
const memoBinding: OperationTokenBinding = {
  ...binding,
  network: "stellar:pubnet",
  payTo: "GDEPOSIT",
  depositMemo: "777",
  asset: "USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  requestHash: "0728d95cc572f28747725dbbb951cb49139051c4599e6e7dd3ddcd5d98488fa1",
};
const unicodeBinding: OperationTokenBinding = {
  ...binding,
  resource: "https://api.example.com/データ?q=€",
};
const DESTINATION_JSON =
  '{"amount":"1000000","asset":"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913","network":"eip155:8453","recipient":"0x3333333333333333333333333333333333333333"}';
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

describe("operation token", () => {
  // Vectors computed independently with Python: the binding serialised with
  // json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False) and encoded as UTF-8,
  // hmac.new(key, ..., hashlib.sha256), and URL-safe base64 without padding. Every member
  // name is ASCII, so Python's code-point order equals the UTF-16 order of RFC 8785.
  it("matches independently computed vectors", () => {
    expect(operationTokenBindingJson(binding, expiry)).toBe(
      `{"amount":"1005000","asset":"0xaf88d065e77c8cc2239327c5edb3a432268e5831","depositMemo":"","destination":${DESTINATION_JSON},"domain":"x402:exact:near-intents:operation-token:1","expiry":"1790331300","network":"eip155:42161","payTo":"0x76b4c56085ed136a8744d52be956396624a730e8","requestHash":"","resource":"https://api.example.com/premium-data"}`,
    );
    expect(issueOperationToken(keys, binding, expiry)).toBe(
      "k1.1790331300.IxnSXqrZ9-XWbmnF-4pJ6aj_wvG16R5sZ3TF9tr-YFA",
    );
    expect(operationTokenBindingJson(memoBinding, expiry)).toBe(
      `{"amount":"1005000","asset":"USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN","depositMemo":"777","destination":${DESTINATION_JSON},"domain":"x402:exact:near-intents:operation-token:1","expiry":"1790331300","network":"stellar:pubnet","payTo":"GDEPOSIT","requestHash":"0728d95cc572f28747725dbbb951cb49139051c4599e6e7dd3ddcd5d98488fa1","resource":"https://api.example.com/premium-data"}`,
    );
    expect(issueOperationToken(keys, memoBinding, expiry)).toBe(
      "k1.1790331300.ncDZMXhjEZ-FAFuGtPUM7BxgnO0Tb1hGZNmQq3J8IFo",
    );
  });

  it("signs text outside ASCII as UTF-8, unescaped", () => {
    expect(operationTokenBindingJson(unicodeBinding, expiry)).toBe(
      `{"amount":"1005000","asset":"0xaf88d065e77c8cc2239327c5edb3a432268e5831","depositMemo":"","destination":${DESTINATION_JSON},"domain":"x402:exact:near-intents:operation-token:1","expiry":"1790331300","network":"eip155:42161","payTo":"0x76b4c56085ed136a8744d52be956396624a730e8","requestHash":"","resource":"https://api.example.com/データ?q=€"}`,
    );
    expect(issueOperationToken(keys, unicodeBinding, expiry)).toBe(
      "k1.1790331300.CReyPU5KiYK5l-jJ3JG2af42seNGjllB5Y52VNrII5U",
    );
  });

  it("verifies through its expiry, inclusive, and returns the expiry", () => {
    const token = issueOperationToken(keys, binding, expiry);
    expect(verifyOperationToken(keys, token, binding, expiry - 1)).toBe(expiry);
    expect(verifyOperationToken(keys, token, binding, expiry)).toBe(expiry);
    expect(verifyOperationToken(keys, token, binding, expiry + 1)).toBeUndefined();
    expect(verifyOperationToken(keys, token, binding, Number.NaN)).toBeUndefined();
  });

  it("binds every quoted term", () => {
    const token = issueOperationToken(keys, binding, expiry);
    const { destination } = binding;
    const variants: OperationTokenBinding[] = [
      { ...binding, network: "eip155:8453" },
      { ...binding, payTo: "0x76b4c56085ED136a8744D52bE956396624a730E8" },
      { ...binding, depositMemo: "1" },
      { ...binding, asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" },
      { ...binding, amount: "1005001" },
      { ...binding, requestHash: "00".repeat(32) },
      { ...binding, resource: "https://api.example.com/other" },
      { ...binding, destination: { ...destination, network: "eip155:1" } },
      { ...binding, destination: { ...destination, asset: destination.asset.toLowerCase() } },
      { ...binding, destination: { ...destination, amount: "1000001" } },
      { ...binding, destination: { ...destination, recipient: "0xSomeoneElse" } },
    ];
    for (const variant of variants) {
      expect(verifyOperationToken(keys, token, variant, expiry)).toBeUndefined();
    }
    expect(verifyOperationToken(keys, token, { ...binding, requestHash: "" }, expiry)).toBe(expiry);
  });

  it("treats an absent and an empty memo as one instrument, in the token and in the key", () => {
    const token = issueOperationToken(keys, binding, expiry);
    const withEmptyMemo = { ...binding, depositMemo: "" };
    expect(verifyOperationToken(keys, token, withEmptyMemo, expiry)).toBe(expiry);
    expect(consumptionKey(withEmptyMemo)).toBe(consumptionKey(binding));
  });

  it("binds the expiry, so a rewritten expiry does not verify", () => {
    const token = issueOperationToken(keys, binding, expiry);
    const [keyId, , mac] = token.split(".");
    const rewritten = `${keyId}.${expiry + 86_400}.${mac}`;
    expect(verifyOperationToken(keys, rewritten, binding, expiry)).toBeUndefined();
  });

  it("accepts only the canonical encoding of a valid token", () => {
    const token = issueOperationToken(keys, binding, expiry);
    const [keyId, exp, mac] = token.split(".");
    const lastAlias = BASE64URL[BASE64URL.indexOf(mac.at(-1)!) ^ 1];
    const aliases = [`${mac}=`, `${mac.slice(0, -1)}${lastAlias}`, mac.replace(/_/g, "/")];
    for (const alias of aliases) {
      expect(alias).not.toBe(mac);
      expect(Buffer.from(alias, "base64url").equals(Buffer.from(mac, "base64url"))).toBe(true);
      const presented = `${keyId}.${exp}.${alias}`;
      expect(verifyOperationToken(keys, presented, binding, expiry)).toBeUndefined();
    }
    expect(verifyOperationToken(keys, `${keyId}.0${exp}.${mac}`, binding, expiry)).toBeUndefined();
  });

  it("rejects an unknown key id and follows key rotation", () => {
    const token = issueOperationToken(keys, binding, expiry);
    const [, exp, mac] = token.split(".");
    expect(verifyOperationToken(keys, `k2.${exp}.${mac}`, binding, expiry)).toBeUndefined();
    const k2 = "x402-near-intents-test-key-000001";
    const rotated: TokenKeys = { keys: { k1: KEY, k2 }, activeKeyId: "k2" };
    expect(verifyOperationToken(rotated, token, binding, expiry)).toBe(expiry);
    expect(issueOperationToken(rotated, binding, expiry).startsWith("k2.")).toBe(true);
    const retired: TokenKeys = { keys: { k2 }, activeKeyId: "k2" };
    expect(verifyOperationToken(retired, token, binding, expiry)).toBeUndefined();
  });

  it("never reads an inherited property as a key", () => {
    const [, exp, mac] = issueOperationToken(keys, binding, expiry).split(".");
    for (const keyId of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(verifyOperationToken(keys, `${keyId}.${exp}.${mac}`, binding, expiry)).toBeUndefined();
      expect(() => issueOperationToken({ ...keys, activeKeyId: keyId }, binding, expiry)).toThrow(
        /missing/,
      );
    }
  });

  it("refuses keys shorter than 32 bytes, to issue and to verify", () => {
    // A token made with the empty key for the first vector, computed with Python as above.
    const forged = "k1.1790331300.i6rBtgHhKmDlF46UXEm7dyisjaTzCcGFLDt-3kr7CXo";
    for (const weak of ["", "k1-secret", "x".repeat(31), new Uint8Array(31)]) {
      const weakKeys: TokenKeys = { keys: { k1: weak }, activeKeyId: "k1" };
      expect(() => issueOperationToken(weakKeys, binding, expiry)).toThrow(/shorter than 32 bytes/);
      expect(verifyOperationToken(weakKeys, forged, binding, expiry)).toBeUndefined();
    }
    const bytes: TokenKeys = { keys: { k1: new Uint8Array(32).fill(7) }, activeKeyId: "k1" };
    const token = issueOperationToken(bytes, binding, expiry);
    expect(verifyOperationToken(bytes, token, binding, expiry)).toBe(expiry);
  });

  it("treats malformed tokens and uncanonicalisable terms as invalid", () => {
    const malformed = ["", "k1", "k1.1790331300", "k1.1790331300.", "k1.abc.mac", "k1.1.m.x"];
    for (const token of malformed) {
      expect(verifyOperationToken(keys, token, binding, expiry)).toBeUndefined();
    }
    const token = issueOperationToken(keys, binding, expiry);
    const broken = { ...binding, resource: "https://api.example.com/\ud83d" };
    expect(verifyOperationToken(keys, token, broken, expiry)).toBeUndefined();
  });

  it("refuses to issue with a bad key id or expiry", () => {
    expect(() =>
      issueOperationToken({ keys: { "k.1": KEY }, activeKeyId: "k.1" }, binding, expiry),
    ).toThrow(/invalid id/);
    expect(() => issueOperationToken({ keys: {}, activeKeyId: "k1" }, binding, expiry)).toThrow(
      /missing/,
    );
    for (const bad of [1.5, 0, -1]) {
      expect(() => issueOperationToken(keys, binding, bad)).toThrow(/expiry/);
    }
  });
});
