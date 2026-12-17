import { describe, expect, it } from "vitest";
import { canonicalJson } from "../../src/canonicalJson";
import type { CanonicalValue } from "../../src/canonicalJson";

describe("canonicalJson", () => {
  it("sorts members at every level and emits no whitespace", () => {
    const value = { b: "2", a: { z: "€", A: 'quote" backslash\\ tab\t' }, B: "1" };
    // Computed independently with Python:
    // json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False).
    expect(canonicalJson(value)).toBe(
      '{"B":"1","a":{"A":"quote\\" backslash\\\\ tab\\t","z":"€"},"b":"2"}',
    );
  });

  it("orders members by UTF-16 code units, as the RFC 8785 sorting example does", () => {
    const value = Object.fromEntries([
      ["€", "Euro Sign"],
      ["\r", "Carriage Return"],
      ["דּ", "Hebrew Letter Dalet With Dagesh"],
      ["1", "One"],
      ["😀", "Emoji: Grinning Face"],
      ["\u0080", "Control"],
      ["ö", "Latin Small Letter O With Diaeresis"],
    ]);
    const text = canonicalJson(value);
    const order = [
      "Carriage Return",
      "One",
      "Control",
      "Latin Small Letter O With Diaeresis",
      "Euro Sign",
      "Emoji: Grinning Face",
      "Hebrew Letter Dalet With Dagesh",
    ].map(name => text.indexOf(name));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every(index => index > 0)).toBe(true);
    expect(text.startsWith('{"\\r":"Carriage Return","1":"One"')).toBe(true);
  });

  it("escapes strings as ECMAScript JSON.stringify does", () => {
    expect(canonicalJson('a"b\\c\n\u0007')).toBe('"a\\"b\\\\c\\n\\u0007"');
    expect(canonicalJson("")).toBe('""');
    expect(canonicalJson({})).toBe("{}");
  });

  it("rejects values outside strings and objects, and lone surrogates", () => {
    const invalid = [1, true, null, undefined, ["a"], { a: 1 }, { a: ["b"] }, { a: undefined }];
    for (const value of invalid) {
      expect(() => canonicalJson(value as unknown as CanonicalValue)).toThrow(TypeError);
    }
    expect(() => canonicalJson("\ud83d")).toThrow(/lone surrogate/);
    expect(() => canonicalJson({ a: "x\ude00" })).toThrow(/lone surrogate/);
    expect(() => canonicalJson({ "\ud83d": "x" })).toThrow(/lone surrogate/);
    expect(canonicalJson("😀")).toBe('"😀"');
  });
});
