/** How a script source spells a number: a plain integer, or whatever else that source resolves to
 *  one (a `#MACRO` in a plaintext script). Undefined for a token that spells none. */
export type TokenCode = (token: string | undefined) => number | undefined;

/** `token` as the integer it spells, or undefined when it spells none or one a number cannot hold
 *  exactly, which no row stores. */
export function safeInt(token: string | undefined): number | undefined {
  const n = Number.parseInt(token ?? '', 10);
  return Number.isSafeInteger(n) ? n : undefined;
}

/** Whether `token` is written as a decimal integer and nothing else. */
export function isDecimal(token: string): boolean {
  return /^-?\d+$/.test(token);
}

/** A token of a source without macros: a decimal integer and nothing else. */
export const decimalCode: TokenCode = (token) =>
  token !== undefined && isDecimal(token) ? safeInt(token) : undefined;

/** Whether one of `tokens` spells an integer a number cannot hold exactly. A reader that takes a
 *  missing number as 0 would read such a line as another line, so it leaves the line unread. */
export function holdsUnsafeInt(tokens: readonly string[]): boolean {
  return tokens.some((token) => isDecimal(token) && safeInt(token) === undefined);
}

/** `table`'s own entry for `key`: a key a script wrote names no inherited member (`constructor`). */
export function ownEntry<Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** One line of a script section as its source holds it: a key and its value tokens. */
export interface ScriptLine {
  readonly key: string;
  readonly values: readonly string[];
}
