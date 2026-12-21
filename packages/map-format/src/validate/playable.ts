import { mapSlotEligibility, type Seat } from '@open-northland/data';
import type { MapScope } from '../files.js';
import { type ScriptDocument, SEAT_PLAYER_TYPES } from '../script/document.js';
import type { ActionLine } from '../script/lines.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';

type SeatEntry = ScriptDocument['seats'][number];

/** Whether a person may take `row`, by its lobby row or by its control without one. */
function personMayTake(script: ScriptDocument, row: SeatEntry): boolean {
  const offer = script.lobby?.offers.find((candidate) => candidate.seat === row.seat);
  const allowed = offer?.allowed.map((control) => SEAT_PLAYER_TYPES[control]);
  return mapSlotEligibility(SEAT_PLAYER_TYPES[row.control], allowed === undefined ? undefined : { allowed })
    .claimable;
}

/** The seat an action makes a unit for or hands units over to; null for any other action. */
function seatGiven(line: ActionLine): unknown {
  switch (line.kind) {
    case 'spawnPeople':
    case 'spawnVehicle':
    case 'spawnBuilding':
    case 'spawnAnimal':
      return line.seat;
    case 'transferGroup':
    case 'transferEverything':
    case 'transferEverythingInArea':
    case 'transferAnimalsInArea':
      return line.to;
    default:
      return null;
  }
}

/**
 * The seats of `script` a person may take that start with nothing to play: each owns no unit, can die,
 * and no rule the game plays makes a unit for it or hands it one. The original's maps hold the other
 * two: a seat that never dies and owns nothing, an onlooker's or one its rules hand people to, and a
 * player whose people its rules make at the start.
 */
export function unitlessPersonSeats(script: ScriptDocument): Seat[] {
  const played = script.folders.flatMap((folder) => folder.rules).filter((rule) => rule.skip !== true);
  const given = new Set<unknown>([
    ...script.units.map((unit) => unit.seat),
    ...played.flatMap((rule) => rule.actions.map(seatGiven)),
  ]);
  return script.seats
    .filter((row) => row.neverDies !== true && !given.has(row.seat) && personMayTake(script, row))
    .map((row) => row.seat);
}

/** Stage 10: the main map lists a seat a person may take, and no such seat starts with nothing to play
 *  ({@link unitlessPersonSeats}). */
export function playableRefusals(main: MapScope): Findings<MapRefusal> {
  const { script } = main;
  const at: FindingDocument = { document: 'script', subMap: null };
  const refusals = new Findings<MapRefusal>();
  const unitless = new Set(unitlessPersonSeats(script));
  for (const [index, row] of script.seats.entries())
    if (unitless.has(row.seat))
      refusals.push(refusal('playable.personSeatWithoutUnit', at, ['seats', index], { seat: row.seat }));
  if (!script.seats.some((row) => personMayTake(script, row)))
    refusals.push(refusal('playable.noPersonSeat', at, ['seats'], {}));
  return refusals;
}
