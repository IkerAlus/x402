const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** The JSON values this package signs: strings and objects of them. */
export type CanonicalValue = string | { readonly [member: string]: CanonicalValue };

/**
 * Serialises a value with the JSON Canonicalization Scheme (RFC 8785): members sorted by
 * UTF-16 code units, ECMAScript string escaping, no whitespace. Only strings and objects are
 * accepted, because numbers, arrays, booleans and null never appear in what this package
 * signs.
 *
 * @param value - A string, or an object of strings and objects
 * @returns The canonical JSON text
 */
export function canonicalJson(value: CanonicalValue): string {
  if (typeof value === "string") {
    if (LONE_SURROGATE.test(value)) {
      throw new TypeError("near-intents: cannot canonicalise a string with a lone surrogate");
    }
    return JSON.stringify(value);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("near-intents: only strings and objects can be canonicalised");
  }
  const members = Object.keys(value)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map(member => `${canonicalJson(member)}:${canonicalJson(value[member])}`);
  return `{${members.join(",")}}`;
}
