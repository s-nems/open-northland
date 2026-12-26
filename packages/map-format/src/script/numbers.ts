import { ContentName, Count, Int32 } from '@open-northland/data';
import { z } from 'zod';
import { AreaId, CounterRef, GroupId, seatOr } from '../ids.js';
import type { LineField } from './line-table.js';
import { RuleSeat, THIS_SEAT } from './seats.js';

/** The kinds of group, in the order a field of several lists them. */
export const GROUP_KINDS = ['people', 'vehicles', 'buildings', 'animals'] as const;

/** The area a source counts in: an area place, or the whole map. Unfilled while null. */
const CountedArea = z.union([AreaId, z.literal('wholeMap')]).nullable();
const ofSeat = { seat: RuleSeat.nullable(), area: CountedArea };
const seatOnly = { seat: RuleSeat.nullable() };

/**
 * A number a rule reads from the running map in place of one the author writes: the value of a counter,
 * what a seat has in an area, a casualty tally of a seat since the match started, or the living members
 * of a group. It is read once, as the line that holds it is judged or run. Goods count those on the
 * ground in the area and the own stock of the seat's finished houses there; the seat `wild` has the wild
 * animals.
 */
export const NumberSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('counter'), counter: CounterRef.nullable() }),
  z.strictObject({ kind: z.literal('people'), ...ofSeat }),
  z.strictObject({ kind: z.literal('soldiers'), ...ofSeat }),
  z.strictObject({ kind: z.literal('civilians'), ...ofSeat }),
  z.strictObject({ kind: z.literal('peopleLost'), ...seatOnly }),
  z.strictObject({ kind: z.literal('soldiersLost'), ...seatOnly }),
  z.strictObject({ kind: z.literal('peopleKilled'), ...seatOnly }),
  z.strictObject({ kind: z.literal('goods'), ...ofSeat, good: ContentName.nullable() }),
  z.strictObject({ kind: z.literal('buildings'), ...ofSeat, houseType: ContentName.nullable() }),
  z.strictObject({ kind: z.literal('vehicles'), ...ofSeat, vehicleType: ContentName.nullable() }),
  z.strictObject({
    kind: z.literal('animals'),
    seat: z.union([seatOr('wild'), z.literal(THIS_SEAT)]).nullable(),
    area: CountedArea,
    species: ContentName.nullable(),
  }),
  z.strictObject({ kind: z.literal('group'), group: GroupId.nullable() }),
]);
export type NumberSource = z.infer<typeof NumberSource>;
export type NumberSourceKind = NumberSource['kind'];

/** A number of either sign, or where it is read from. */
export const SourcedInt = z.union([Int32, NumberSource]);
/** A count, or where it is read from; a source below zero counts as none. */
export const SourcedCount = z.union([Count, NumberSource]);

const SEAT: LineField = { name: 'seat', value: 'seat', into: ['player'] };
const AREA: LineField = { name: 'area', value: 'areaOrWholeMap', into: ['point', 'range'] };
/** The fields of each kind of source, as a line's are described. */
export const NUMBER_SOURCE_FIELDS: Readonly<Record<NumberSourceKind, readonly LineField[]>> = {
  counter: [{ name: 'counter', value: 'counter', into: ['counter'] }],
  people: [SEAT, AREA],
  soldiers: [SEAT, AREA],
  civilians: [SEAT, AREA],
  peopleLost: [SEAT],
  soldiersLost: [SEAT],
  peopleKilled: [SEAT],
  goods: [SEAT, AREA, { name: 'good', value: 'good', into: ['good'] }],
  buildings: [SEAT, AREA, { name: 'houseType', value: 'houseType', into: ['houseType'] }],
  vehicles: [SEAT, AREA, { name: 'vehicleType', value: 'vehicleType', into: ['vehicleType'] }],
  animals: [
    { name: 'seat', value: 'wildSeat', into: ['player'] },
    AREA,
    { name: 'species', value: 'tribe', into: ['tribe'] },
  ],
  group: [
    {
      name: 'group',
      value: 'namedGroup',
      into: ['group'],
      groups: GROUP_KINDS,
    },
  ],
};

/** The source a field holds, or undefined for one that holds a written number, another value or none. */
export function numberSourceOf(value: unknown): NumberSource | undefined {
  return typeof value === 'object' && value !== null && 'kind' in value && isSourceKind(value.kind)
    ? (value as NumberSource)
    : undefined;
}

const isSourceKind = (kind: unknown): kind is NumberSourceKind =>
  typeof kind === 'string' && Object.hasOwn(NUMBER_SOURCE_FIELDS, kind);
