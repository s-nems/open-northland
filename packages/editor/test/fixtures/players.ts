import { ScriptDocument } from '@open-northland/data/map-format';
import { MAP_ID } from './map.js';

/** A main map's script of `fields` over an empty one: no seat, rule or unit. */
export function playersScript(fields: Readonly<Record<string, unknown>> = {}): ScriptDocument {
  return ScriptDocument.parse({
    header: { document: 'script', format: 1, map: MAP_ID },
    seats: [],
    relations: [],
    relationLocks: [],
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    units: [],
    families: [],
    start: { papers: [], permissions: [], weather: [] },
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
    unparsed: [],
    ...fields,
  });
}

/** A seat row of `seat` in `colour`, the computer's, a viking. */
export const seatRow = (seat: number, colour: string, fields: Readonly<Record<string, unknown>> = {}) => ({
  seat,
  type: 'computer',
  tribe: 'viking',
  colour,
  ...fields,
});

/** A plan of `seat` holding one condition, so it is not blank. */
export const heldPlan = (seat: number) => ({
  seat,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: [],
  conditions: [{ slot: 1, kind: 'true' }],
  tasks: [],
  unparsed: [],
});
