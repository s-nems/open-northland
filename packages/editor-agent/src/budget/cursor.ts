import { refusalLine } from '../call/index.js';

/** Where a list goes on: the row it resumes at and the map's `rev` when the cursor was issued. */
export interface ListCursor {
  readonly offset: number;
  readonly rev: number;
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
const CURSOR = new RegExp(`^${PREFIX}([0-9a-z]+)\\${SEPARATOR}([0-9a-z]+)$`);

export const cursorText = ({ offset, rev }: ListCursor): string =>
  `${PREFIX}${offset.toString(RADIX)}${SEPARATOR}${rev.toString(RADIX)}`;

/** The offset `written` resumes at, the first row without one. A cursor of another rev still reads;
 *  the answer says the map changed since. */
export function readCursor(written: string | undefined, rev: number): CursorAnswer {
  if (written === undefined) return { ok: true, offset: 0, changedSince: null };
  const match = CURSOR.exec(written);
  const offset = match?.[1] === undefined ? Number.NaN : Number.parseInt(match[1], RADIX);
  const issued = match?.[2] === undefined ? Number.NaN : Number.parseInt(match[2], RADIX);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(issued)) {
    const message = `cursor "${written}" is not one this server issued. Copy it from the end of the last answer, or leave it out to start over.`;
    return { ok: false, refusal: refusalLine('badCursor', message) };
  }
  return { ok: true, offset, changedSince: issued === rev ? null : issued };
}
