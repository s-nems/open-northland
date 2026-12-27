import { MAX_NICK_LENGTH, MAX_RELAY_BUILD_LENGTH, MAX_TOKEN_LENGTH, MIN_TOKEN_LENGTH } from '../limits.js';
import type { PlayerFlag } from '../messages.js';
import { asCount, asNonNegativeNumber, asString } from '../untrusted.js';

const TOKEN_SHAPE = /^[A-Za-z0-9_-]+$/;
const FLAG_SHAPE = /^[A-Z]{2}$/;
/** Without control, invisible and direction-changing characters and line breaks. One this runtime's Unicode does
 *  not know passes, as the peer's may be newer: a refusal would cost the whole message. The code points in
 *  numbers are kept for invisible characters. */
const PRINTABLE =
  /^[^\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Noncharacter_Code_Point}\u2065\ufff0-\ufff8\u{e0000}-\u{e00ff}\u{e01f0}-\u{e0fff}]+$/u;

export function parseToken(value: unknown, at: string): string {
  const token = asString(value, at, MAX_TOKEN_LENGTH);
  if (token.length < MIN_TOKEN_LENGTH || !TOKEN_SHAPE.test(token)) {
    throw new Error(`${at}: expected ${MIN_TOKEN_LENGTH} to ${MAX_TOKEN_LENGTH} url-safe characters`);
  }
  return token;
}

export function parseNick(value: unknown, at: string): string {
  return parseLine(value, at, MAX_NICK_LENGTH);
}

/** `raw.flag` when it is there: two capital letters. Which codes a client can draw is its own concern. */
export function parseFlag(
  raw: Readonly<Record<string, unknown>>,
  at: string,
): { readonly flag?: PlayerFlag } {
  if (raw.flag === undefined) return {};
  if (typeof raw.flag !== 'string' || !FLAG_SHAPE.test(raw.flag))
    throw new Error(`${at}: expected two capital letters`);
  return { flag: raw.flag };
}

export function parseRelayBuild(value: unknown, at: string): string {
  return parseLine(value, at, MAX_RELAY_BUILD_LENGTH);
}

/** One printable line, trimmed and non-empty. */
export function parseLine(value: unknown, at: string, maxLength: number): string {
  const line = asString(value, at, maxLength).trim();
  if (line.length === 0) throw new Error(`${at}: empty`);
  if (!PRINTABLE.test(line)) throw new Error(`${at}: expected one printable line without control characters`);
  return line;
}

/** The latest time a JavaScript `Date` holds, in epoch milliseconds. */
const MAX_DATE_MS = 8.64e15;

export function asTimestamp(value: unknown, at: string): number {
  const time = asNonNegativeNumber(value, at);
  if (time > MAX_DATE_MS) throw new Error(`${at}: ${time} is past the last date`);
  return time;
}

/** A timestamp in whole milliseconds. */
export function asWholeTimestamp(value: unknown, at: string): number {
  return asTimestamp(asCount(value, at), at);
}

export function assertNever(value: never): never {
  throw new Error(`unreachable: ${JSON.stringify(value)}`);
}
