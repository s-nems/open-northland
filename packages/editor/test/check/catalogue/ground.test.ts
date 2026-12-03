import { GROUND_LAND, GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { groundFindings, mapGround } from '../../../src/check/catalogue/ground.js';
import { stageOfFix } from '../../../src/check/fix.js';
import { subjectKey } from '../../../src/check/subject.js';
import { openMapModel } from '../../../src/model/index.js';
import { openedFixture } from '../../fixtures/map.js';
import { playersScript, seatRow } from '../../fixtures/players.js';

/** A map of 20 x 10 cells, so 40 x 20 nodes: land, with water in columns 18 to 21 from top to bottom. */
const SIZE = { width: 20, height: 10 };
const NODE_WIDTH = SIZE.width * HALF_CELLS_PER_CELL;
const NODES = NODE_WIDTH * SIZE.height * HALF_CELLS_PER_CELL;
const RIVER = { from: 18, to: 21 };
const HQ = 'viking hq';

function lattice() {
  const kinds = new Uint8Array(NODES).fill(GROUND_LAND);
  for (let node = 0; node < NODES; node++) {
    const hx = node % NODE_WIDTH;
    if (hx >= RIVER.from && hx <= RIVER.to) kinds[node] = GROUND_WATER;
  }
  return { kinds, edges: new Uint8Array(NODES) };
}

const hq = (id: string, seat: number, hx: number) =>
  ({ id, kind: 'building', hx, hy: 10, seat, houseType: HQ, set: 'viking' }) as const;

function mapWith(fields: Record<string, unknown>, fish: { hx: number; hy: number; count: number }[] = []) {
  const { map } = openedFixture();
  const terrain = { ...map.main.terrain, width: SIZE.width, height: SIZE.height, fish };
  return openMapModel({ ...map, main: { ...map.main, terrain, script: playersScript(fields) } });
}

/** The fixture's well, its door a node east of its anchor, and a ship house, which may stand on water;
 *  the other houses have no door. */
const WELL = 'viking well';
const SHIPYARD = 'viking shipyard';
const houseWater = ({ houseType }: { readonly houseType: string }) =>
  houseType === SHIPYARD ? null : { door: houseType === WELL ? { dx: 1, dy: 0 } : null };

const found = (model: ReturnType<typeof mapWith>) =>
  groundFindings(model, mapGround(lattice(), SIZE.width, SIZE.height), {
    isHeadquarters: ({ houseType }) => houseType === HQ,
    houseWater,
  }).map((finding) => ({
    check: finding.check,
    message: finding.message.key,
    subject: subjectKey(finding.subject),
    ...(finding.fix?.to.kind === 'unit' ? { fixedIn: stageOfFix(finding.fix.to) } : {}),
    node: finding.node,
  }));

describe('the checks of the ground', () => {
  it('names a fish shoal off the water and a unit off the land, a ship and its crew not', () => {
    const units = [
      { id: 'u1', kind: 'person', hx: 19, hy: 4, seat: 0, tribe: 'viking', job: 'carrier' },
      { id: 'u2', kind: 'person', hx: 4, hy: 4, seat: 0, tribe: 'viking', job: 'carrier' },
      { id: 'u3', kind: 'vehicle', hx: 20, hy: 6, seat: 0, tribe: 'viking', vehicleType: 'ship' },
      {
        ...{ id: 'u4', kind: 'person', hx: 20, hy: 6, seat: 0, tribe: 'viking', job: 'carrier' },
        crews: { vehicle: 'u3', inside: true },
      },
    ];
    const model = mapWith({ seats: [seatRow(0, 'blue', { control: 'human' })], units }, [
      { hx: 19, hy: 8, count: 4 },
      { hx: 6, hy: 8, count: 4 },
    ]);
    expect(found(model)).toEqual([
      {
        check: 'objects.fishOffWater',
        message: 'check.problems.objects.fishOffWater',
        subject: '/cell83',
        node: { hx: 6, hy: 8 },
      },
      {
        check: 'objects.unitOffLand',
        message: 'check.problems.objects.unitOffLand',
        subject: '/u1',
        // A player's unit is fixed where Obiekty shows it selected.
        fixedIn: 'objects',
        node: { hx: 19, hy: 4 },
      },
    ]);
  });

  it('names a house the game leaves out for its door or anchor in water, a ship house as a unit off land', () => {
    const house = (id: string, name: string, hx: number) =>
      ({ id, kind: 'building', hx, hy: 4, seat: 0, houseType: name, set: 'viking' }) as const;
    const model = mapWith({
      seats: [seatRow(0, 'blue', { control: 'human' })],
      units: [
        house('u1', WELL, RIVER.from - 1),
        house('u2', WELL, 4),
        house('u3', 'viking home', RIVER.from),
        house('u4', SHIPYARD, RIVER.from),
      ],
    });
    const inWater = (subject: string, hx: number) => ({
      check: 'objects.houseInWater',
      message: 'check.problems.objects.houseInWater',
      subject,
      fixedIn: 'objects',
      node: { hx, hy: 4 },
    });
    expect(found(model)).toEqual([
      inWater('/u1', RIVER.from - 1),
      inWater('/u3', RIVER.from),
      {
        check: 'objects.unitOffLand',
        message: 'check.problems.objects.unitOffLand',
        subject: '/u4',
        fixedIn: 'objects',
        node: { hx: RIVER.from, hy: 4 },
      },
    ]);
  });

  it('names the start on a land apart from the land most starts share, a closed seat left out', () => {
    const seats = [
      seatRow(0, 'blue', { control: 'human' }),
      seatRow(1, 'red'),
      seatRow(2, 'green'),
      seatRow(3, 'grey', { control: 'none' }),
    ];
    const model = mapWith({
      seats,
      units: [hq('u1', 0, 4), hq('u2', 1, 10), hq('u3', 2, 30), hq('u4', 3, 32)],
    });
    expect(found(model)).toEqual([
      {
        check: 'players.unreachableStart',
        message: 'check.problems.players.startApart',
        subject: '/seat2',
        node: { hx: 30, hy: 10 },
      },
    ]);
  });

  it('names no start apart where no land holds most starts: an island each, or each pair', () => {
    const seats = [
      seatRow(0, 'blue', { control: 'human' }),
      seatRow(1, 'red'),
      seatRow(2, 'green'),
      seatRow(3, 'grey'),
    ];
    const alone = mapWith({ seats: seats.slice(0, 2), units: [hq('u1', 0, 4), hq('u2', 1, 30)] });
    const pairs = mapWith({
      seats,
      units: [hq('u1', 0, 4), hq('u2', 1, 10), hq('u3', 2, 30), hq('u4', 3, 34)],
    });
    expect([found(alone), found(pairs)]).toEqual([[], []]);
  });
});
