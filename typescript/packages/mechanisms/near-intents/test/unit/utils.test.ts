import { describe, expect, it } from "vitest";
import { consumptionKey, normalizeTxHash, operationKey } from "../../src/utils";

describe("normalizeTxHash", () => {
  it("lowercases hex hashes with or without the 0x prefix", () => {
    expect(normalizeTxHash("0xABCDef0123")).toBe("0xabcdef0123");
    expect(normalizeTxHash("ABCDEF0123")).toBe("abcdef0123");
    expect(normalizeTxHash("0xABCDef0123")).toBe(normalizeTxHash("0xabcdEF0123"));
  });

  it("keeps non-hex hashes exactly as presented", () => {
    const solana =
      "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
    expect(normalizeTxHash(solana)).toBe(solana);
    expect(normalizeTxHash("0xnothex")).toBe("0xnothex");
  });
});

describe("operationKey", () => {
  it("joins network, deposit address and memo as presented", () => {
    expect(operationKey("eip155:42161", "0xAbC")).toBe("eip155:42161:0xAbC");
    expect(operationKey("stellar:pubnet", "GDEPOSIT", "777")).toBe("stellar:pubnet:GDEPOSIT:777");
    expect(operationKey("stellar:pubnet", "GDEPOSIT", "")).toBe("stellar:pubnet:GDEPOSIT:");
  });
});

describe("consumptionKey", () => {
  const payTo = "0x76b4c56085ed136a8744d52be956396624a730e8";

  it("joins the network, the deposit address and the memo", () => {
    expect(consumptionKey({ network: "eip155:42161", payTo })).toBe(`eip155:42161:${payTo}`);
    const withMemo = { network: "stellar:pubnet", payTo: "GDEPOSIT", depositMemo: "777" };
    expect(consumptionKey(withMemo)).toBe("stellar:pubnet:GDEPOSIT:777");
  });

  it("gives an instrument one key whether its memo is absent or empty", () => {
    const instrument = { network: "eip155:42161", payTo };
    expect(consumptionKey({ ...instrument, depositMemo: "" })).toBe(consumptionKey(instrument));
    expect(consumptionKey({ ...instrument, depositMemo: undefined })).toBe(
      consumptionKey(instrument),
    );
  });
});
