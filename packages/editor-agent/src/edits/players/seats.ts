import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { EditCode } from '../codes.js';
import type { JsonPath, Problem } from '../problems.js';
import { problem, sent } from '../problems.js';

/** `0 (viking), 1 (viking), 2 (frank)`: the scope's seats with their tribes. */
export const seatsText = (script: ScriptDocument): string =>
  script.seats.map(({ seat, tribe }) => `${seat} (${tribe})`).join(', ');

export const hasSeat = (script: ScriptDocument, seat: unknown): seat is Seat =>
  script.seats.some((entry) => entry.seat === seat);

/** Why `written` is no seat of the scope, with its seats; null for one it lists. */
export function seatProblem(script: ScriptDocument, written: unknown, path: JsonPath): Problem | null {
  if (hasSeat(script, written)) return null;
  const code: EditCode = typeof written === 'number' ? 'unknownSeat' : 'invalidValue';
  return problem(path, code, `got ${sent(written)}. This scope has the seats ${seatsText(script)}.`);
}

/** The refusal of an id that names a seat, or seats, the scope does not list. */
export const unknownSeatsRefusal = (script: ScriptDocument, id: string, form: string) => ({
  code: 'unknownSeat' as const,
  message: `got "${id}". It takes ${form}; this scope has the seats ${seatsText(script)}.`,
});
