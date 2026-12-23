/** SQLite casts, ordering and LIKE matching reproduced in JavaScript. */

// Longest prefix SQLite reads as an integer, as a real number
const INTEGER_PREFIX = /^\s*[+-]?\d+/;
const REAL_PREFIX = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

/**
 * `CAST(value AS INTEGER)`: the longest integer prefix, 0 without one ("12abc" is
 * 12, "3.7" is 3).
 */
export function castInteger(value: string): number {
  const match = INTEGER_PREFIX.exec(value);
  return match ? Number.parseInt(match[0], 10) : 0;
}

/**
 * `CAST(value AS REAL)`: the longest real number prefix, 0 without one ("1e3" is
 * 1000).
 */
export function castReal(value: string): number {
  const match = REAL_PREFIX.exec(value);
  return match ? Number.parseFloat(match[0]) : 0;
}

/** A value SQLite can order. */
export type SqlOrderable = number | string | boolean | null | undefined;

/**
 * Compares two values like `ORDER BY`: NULL, then numbers and booleans, then texts
 * in binary order.
 *
 * @returns Negative, zero or positive
 *
 * @see _proofs/Proofs/Utils/Ordering.lean
 */
export function compareValues(a: SqlOrderable, b: SqlOrderable): number {
  const rank = (value: SqlOrderable) =>
    value === null || value === undefined ? 0 : typeof value === "string" ? 2 : 1;
  const rankA = rank(a);
  const rankB = rank(b);
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  if (rankA === 0) {
    return 0;
  }
  if (rankA === 1) {
    return Number(a) - Number(b);
  }
  // UTF-8 bytes, `<` compares UTF-16 code units
  return Buffer.compare(Buffer.from(a as string), Buffer.from(b as string));
}

/**
 * Builds a matcher for `LOWER(column) LIKE '%' || LOWER(search) || '%'`, where `%`
 * matches any text and `_` any character.
 */
export function containsLike(search: string): (text: string) => boolean {
  const body = [...search.toLowerCase()]
    .map((char) => {
      if (char === "%") {
        return "[\\s\\S]*";
      }
      if (char === "_") {
        return "[\\s\\S]";
      }
      return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  const pattern = new RegExp(body, "u");
  return (text: string) => pattern.test(text.toLowerCase());
}
