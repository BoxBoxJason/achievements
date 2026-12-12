/**
 * SQLite semantics reproduced in JavaScript, for the state the extension
 * keeps in memory instead of querying the database each time. Each helper
 * matches what the replaced SQL did, so the move does not change behavior.
 *
 * @module sqlite
 * @author BoxBoxJason
 */

// Longest prefix of a text that SQLite reads as an integer / a real number
const INTEGER_PREFIX = /^\s*[+-]?\d+/;
const REAL_PREFIX = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

/**
 * `CAST(value AS INTEGER)` of a stored text value: its longest integer
 * prefix, 0 when there is none ("12abc" is 12, "3.7" is 3, "" is 0).
 *
 * @param {string} value - The stored value
 * @returns {number} - The integer
 */
export function castInteger(value: string): number {
  const match = INTEGER_PREFIX.exec(value);
  return match ? Number.parseInt(match[0], 10) : 0;
}

/**
 * `CAST(value AS REAL)` of a stored text value: its longest real number
 * prefix, 0 when there is none ("1e3" is 1000, "12abc" is 12, "" is 0).
 *
 * @param {string} value - The stored value
 * @returns {number} - The real number
 */
export function castReal(value: string): number {
  const match = REAL_PREFIX.exec(value);
  return match ? Number.parseFloat(match[0]) : 0;
}

/** A value as SQLite orders it */
export type SqlOrderable = number | string | boolean | null | undefined;

/**
 * Compare two values the way `ORDER BY` does: NULL first, then numbers
 * (booleans are stored as 0 / 1), then texts in binary order.
 *
 * @param {SqlOrderable} a - The first value
 * @param {SqlOrderable} b - The second value
 * @returns {number} - Negative, zero or positive, as Array.prototype.sort expects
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
  if (a === b) {
    return 0;
  }
  return (a as string) < (b as string) ? -1 : 1;
}

/**
 * Matcher for `LOWER(column) LIKE '%' || LOWER(search) || '%'`: a case
 * insensitive substring search where `%` in the search matches any text and
 * `_` any single character.
 *
 * @param {string} search - The searched text
 * @returns {(text: string) => boolean} - Whether a text matches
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
