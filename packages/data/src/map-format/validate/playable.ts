import { mapSlotEligibility } from '../../map-lobby.js';
import type { MapPlayerSlot } from '../../schema/maps/script.js';
import type { MapScope } from '../files.js';
import type { ScriptDocument } from '../script.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';

type SeatControl = ScriptDocument['seats'][number]['type'];
/** A seat's control as the lobby's rule names it. */
const LOBBY_CONTROL: Readonly<Record<SeatControl, MapPlayerSlot['type']>> = {
  human: 'human',
  computer: 'ai',
  none: 'none',
};

/** Stage 10: the main map lists a seat a person may take, and every such seat owns a unit. */
export function playableRefusals(main: MapScope): Findings<MapRefusal> {
  const { script } = main;
  const at: FindingDocument = { document: 'script', subMap: null };
  const owners = new Set(script.units.map((unit) => unit.seat));
  const refusals = new Findings<MapRefusal>();
  let personSeats = 0;
  for (const [index, row] of script.seats.entries()) {
    const offer = script.lobby?.offers.find((candidate) => candidate.seat === row.seat);
    const allowed = offer?.allowed.map((control) => LOBBY_CONTROL[control]);
    if (!mapSlotEligibility(LOBBY_CONTROL[row.type], allowed).claimable) continue;
    personSeats++;
    if (!owners.has(row.seat)) {
      refusals.push(refusal('playable.personSeatWithoutUnit', at, ['seats', index], { seat: row.seat }));
    }
  }
  if (personSeats === 0) refusals.push(refusal('playable.noPersonSeat', at, ['seats'], {}));
  return refusals;
}
