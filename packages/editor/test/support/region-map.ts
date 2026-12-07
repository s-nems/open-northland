import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { overlayValue, ScriptDocument } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import type { History } from '../../src/history/index.js';
import type { MapModel } from '../../src/model/index.js';
import type { GroundRules } from '../../src/terrain/ground-rules.js';
import { ruledMap } from './ruled-map.js';

const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

/** The cells the tests copy: 16 x 14 cells of the ruled map, its first row odd. */
export const REGION_BOX: CellBox = { minCol: 10, maxCol: 25, minRow: 9, maxRow: 22 };

/** Nodes inside {@link REGION_BOX} and one on the half row just below its last row of vertices. */
const INSIDE = {
  house: { hx: 24, hy: 20 },
  carrier: { hx: 26, hy: 22 },
  cart: { hx: 30, hy: 24 },
  wife: { hx: 28, hy: 26 },
  sheep: { hx: 34, hy: 30 },
  post: { hx: 36, hy: 32 },
} as const;
export const BELOW_REGION = { hx: 30, hy: 45 } as const;
/** Where the headquarters of seat 1 stands, inside the region. */
export const HEADQUARTERS = { hx: 40, hy: 36 } as const;

/** The house record the tests take for a headquarters. */
export const HEADQUARTERS_HOUSE = 'viking hq';
export const isHeadquarters = ({ houseType }: { readonly houseType: string }): boolean =>
  houseType === HEADQUARTERS_HOUSE;

/** The colours two of the region's cells are tinted with. */
const DUSK = 0x675e57;
const SUN = 0x968a79;

/** The road kind of the road's middle node. */
export const EARTH_ROAD = 'overlay road earth';

/**
 * The ruled map with something in every lane and list a region carries, most of it inside
 * {@link REGION_BOX}: heights that differ from vertex to vertex, tints, shade and roughness exceptions,
 * two hand-picked cells, the road with one node of earth road, objects with levels and an owned wall, two shoals, and units of every
 * kind: a house a carrier lives in, a cart he crews, his wife, a child of hers outside the region, a
 * sheep of a group, a signpost, the headquarters of seat 1, and a person just below the region.
 */
export function regionMap(rules: GroundRules): { readonly model: MapModel; readonly history: History } {
  const { model, history } = ruledMap(rules);
  const terrain = model.main.terrain;
  const { width } = terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const node = ({ hx, hy }: { readonly hx: number; readonly hy: number }) => hy * nodeWidth + hx;
  const edit = model.editTerrain(null);
  const ELEVATION_SPAN = 200;
  const [COLUMN_STRIDE, ROW_STRIDE] = [7, 13];
  for (let cell = 0; cell < terrain.lanes.elevation.length; cell++) {
    const column = cell % width;
    const row = Math.floor(cell / width);
    edit.set('elevation', cell, (column * COLUMN_STRIDE + row * ROW_STRIDE) % ELEVATION_SPAN);
  }
  edit.set('tints', 11 * width + 12, DUSK);
  edit.set('tints', 15 * width + 20, SUN);
  edit.set('shade', 10 * width + 12, 200);
  edit.set('shade', 14 * width + 20, 30);
  const record = edit.nameIndex('transitions', 'meadow 2');
  for (const cell of [11 * width + 14, 12 * width + 14, 14 * width + 18]) {
    edit.set('picks', cell, 1);
    edit.set('transitionsA1', cell, overlayValue(record, 1));
    edit.set('transitionsB1', cell, overlayValue(record, 4));
  }
  for (const at of [
    { hx: 20, hy: 18 },
    { hx: 21, hy: 18 },
    { hx: 22, hy: 19 },
  ])
    edit.set('roads', node(at), 1);
  edit.set('roadKind', node({ hx: 21, hy: 18 }), edit.nameIndex('roadKinds', EARTH_ROAD));
  edit.set('roughness', node({ hx: 30, hy: 30 }), 5);
  const stone = edit.nameIndex('objects', 'stone 01');
  const wall = edit.nameIndex('objects', 'wall 01');
  edit.set('objectType', node({ hx: 22, hy: 18 }), 0);
  edit.set('objectLevel', node({ hx: 22, hy: 18 }), 3);
  edit.set('objectType', node({ hx: 41, hy: 31 }), stone);
  edit.set('objectLevel', node({ hx: 41, hy: 31 }), 1);
  edit.set('objectType', node({ hx: 44, hy: 34 }), wall);
  edit.set('objectLevel', node({ hx: 44, hy: 34 }), 100);
  edit.set('objectOwner', node({ hx: 44, hy: 34 }), 1);
  edit.addFish({ hx: 40, hy: 25, count: 3 });
  edit.addFish({ hx: 120, hy: 100, count: 9 });
  edit.finish(STEP);

  const person = { kind: 'person', seat: 0, profession: 'carrier' } as const;
  const { script } = model.main;
  model.setDocument(
    null,
    'script',
    ScriptDocument.parse({
      ...script,
      groups: [{ id: 'ga7', kind: 'animals', label: 'Stado' }],
      units: [
        ...script.units,
        { id: 'u3', kind: 'building', ...INSIDE.house, seat: 0, houseType: 'viking home', set: 'viking' },
        {
          id: 'u4',
          ...person,
          ...INSIDE.carrier,
          home: 'u3',
          crews: { vehicle: 'u5' },
        },
        { id: 'u5', kind: 'vehicle', ...INSIDE.cart, seat: 0, vehicleType: 'handcart' },
        { id: 'u6', ...person, ...INSIDE.wife },
        { id: 'u7', ...person, hx: 100, hy: 100 },
        { id: 'u8', kind: 'animal', ...INSIDE.sheep, seat: 'wild', species: 'sheep', group: 'ga7' },
        { id: 'u9', kind: 'signpost', ...INSIDE.post, seat: 0 },
        { id: 'u10', ...person, ...BELOW_REGION },
        {
          id: 'u11',
          kind: 'building',
          ...HEADQUARTERS,
          seat: 1,
          houseType: HEADQUARTERS_HOUSE,
          set: 'viking',
        },
      ],
      families: [
        { kind: 'couple', woman: 'u6', man: 'u4' },
        { kind: 'child', child: 'u7', mother: 'u6' },
      ],
    }),
    ['units'],
  );
  return { model, history };
}
