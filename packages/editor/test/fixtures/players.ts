import { MAP_FORMAT_VERSION, ScriptDocument } from '@open-northland/data/map-format';
import { MAP_ID } from './map.js';

/** A main map's script of `fields` over an empty one: no seat, rule or unit. */
export function playersScript(fields: Readonly<Record<string, unknown>> = {}): ScriptDocument {
  return ScriptDocument.parse({
    header: { document: 'script', format: MAP_FORMAT_VERSION, map: MAP_ID },
    seats: [],
    victory: [],
    relations: [],
    relationFlags: [],
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    units: [],
    families: [],
    start: { papers: [], bans: [], weather: [] },
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
    ...fields,
  });
}

/** A seat row of `seat` in `color`, the computer's, a viking. */
export const seatRow = (seat: number, color: string, fields: Readonly<Record<string, unknown>> = {}) => ({
  seat,
  control: 'computer',
  tribe: 'viking',
  color,
  ...fields,
});

type Unit = ScriptDocument['units'][number];

/** The empty script holding `units`. */
export const scriptWithUnits = (units: readonly Unit[]): ScriptDocument => ({
  ...playersScript(),
  units: [...units],
});

/** A script of one seat, blue, holding `units` and `fields`. */
export const oneSeatScript = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue')], units, ...fields });

/** A plan of `seat` holding one condition, so it is not blank. */
export const heldPlan = (seat: number) => ({
  seat,
  conditions: [{ slot: 1, kind: 'always' }],
  tasks: [],
});
