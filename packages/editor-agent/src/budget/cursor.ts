import { jsonFingerprint } from '@open-northland/data';
import { refusalLine } from '../call/index.js';

/** Where a list goes on: the row it resumes at, the map's `rev` when the cursor was issued, and the key
 *  of the call that issued it. */
export interface ListCursor {
  readonly offset: number;
  readonly rev: number;
  readonly key: string;
}

export type CursorAnswer =
  | {
      readonly ok: true;
      readonly offset: number;
      /** The rev the cursor was issued at where the map changed since, else null. */
      readonly changedSince: number | null;
    }
  | { readonly ok: false; readonly refusal: string };

/** Numbers print in base 36 so a cursor stays short; it is opaque to the agent. */
const RADIX = 36;
const PREFIX = 'c';
const SEPARATOR = '.';
/** Hex digits of a call key. An agent design value: two calls of one session never share one. */
const KEY_LENGTH = 6;
const CURSOR = new RegExp(
  `^${PREFIX}([0-9a-z]+)\\${SEPARATOR}([0-9a-z]+)\\${SEPARATOR}([0-9a-f]{${KEY_LENGTH}})$`,
);

/** The key that binds a cursor to the call issuing it: the tool and every argument but the cursor. */
export function cursorKey(tool: string, args: Readonly<Record<string, unknown>>): string {
  const { cursor: _cursor, ...rest } = args;
  return jsonFingerprint({ tool, args: rest }).slice(0, KEY_LENGTH);
}

export const cursorText = ({ offset, rev, key }: ListCursor): string =>
  `${PREFIX}${offset.toString(RADIX)}${SEPARATOR}${rev.toString(RADIX)}${SEPARATOR}${key}`;

/**
 * The offset `written` resumes at for the call of `key`, the first row without one. A cursor of another
 * rev still reads, the answer saying the map changed since; one of another call is refused.
 */
export function readCursor(written: string | undefined, rev: number, key: string): CursorAnswer {
  if (written === undefined) return { ok: true, offset: 0, changedSince: null };
  const match = CURSOR.exec(written);
  const offset = match?.[1] === undefined ? Number.NaN : Number.parseInt(match[1], RADIX);
  const issued = match?.[2] === undefined ? Number.NaN : Number.parseInt(match[2], RADIX);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(issued)) {
    const message = `cursor "${written}" is not one this server issued. Copy it from the end of the last answer, or leave it out to start over.`;
    return { ok: false, refusal: refusalLine('badCursor', message) };
  }
  if (match?.[3] !== key) {
    const message = `cursor "${written}" is not a cursor of this call: it was issued for another call (another tool or other arguments) or not by this server. Start the query again without cursor.`;
    return { ok: false, refusal: refusalLine('otherCursor', message) };
  }
  return { ok: true, offset, changedSince: issued === rev ? null : issued };
}
