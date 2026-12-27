import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import {
  encodeTerrain,
  MAX_DICTIONARY_NAMES,
  MAX_FISH_SWARMS,
  MAX_LONG_LIST_ENTRIES,
  overlayValue,
  ScriptDocument,
  TerrainDocument,
  writeMapDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import type { History } from '../../../src/history/index.js';
import { newMapDocuments } from '../../../src/io/save-documents.js';
import {
  decodedTerrainOf,
  halfTurnedRegion,
  IN_SET,
  MAP_SIDE,
  type MapModel,
  mirroredRegion,
  NO_OBJECT,
  NO_OWNER,
  placedBox,
  placedNode,
  placeNear,
  placeOfCells,
  quarterTurnedRegion,
  type Region,
  type RegionPlace,
  regionSteps,
  scopeOf,
} from '../../../src/model/index.js';
import { addSubMap } from '../../../src/sub-maps/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import {
  commitRegionEdit,
  copyRegion,
  planRegionEdit,
  type RegionRequest,
  regionLoses,
} from '../../../src/terrain/index.js';
import { canonicalScript } from '../../support/canonical-script.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { EARTH_ROAD, HEADQUARTERS, isHeadquarters, REGION_BOX, regionMap } from '../../support/region-map.js';
import { misbaked, misruled } from '../../support/ruled-checks.js';
import { STORED_STAMP } from '../../support/save-stamps.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const HERE = placeOfCells(REGION_BOX);
/** A place on the meadow south-east of the region, clear of it. */
const ELSEWHERE = { hx: 80, hy: 90 } as const;

const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STORED_STAMP).writes.map((write) => write.text);
const terrainText = (model: MapModel): string =>
  writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(model.main.terrain)));

function commit(model: MapModel, history: History, request: RegionRequest) {
  const edit = planRegionEdit(model, null, request, RULES, isHeadquarters);
  if ('refused' in edit) throw new Error(`refused: ${edit.refused}`);
  commitRegionEdit(model, history, RULES, edit);
  return edit;
}

/** The colour the region's objects are tinted with. */
const OBJECT_TINT = 0x675e57;

const paste = (region: Region, to: RegionPlace): RegionRequest => ({ region, from: null, to, objects: true });
const near = (region: Region) => placeNear(region, ELSEWHERE.hx, ELSEWHERE.hy);
/** The node index of `(hx, hy)` on the model's main map. */
const nodeOf = (model: MapModel, hx: number, hy: number) =>
  hy * model.main.terrain.width * HALF_CELLS_PER_CELL + hx;

describe('paste region', () => {
  it('where it came from changes no lane, and gives its units fresh ids, their links to each other kept', () => {
    const { model, history } = regionMap(RULES);
    const terrain = terrainText(model);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const edit = commit(model, history, paste(region, HERE));
    expect(terrainText(model)).toBe(terrain);
    const units = model.main.script.units;
    expect(units.map((unit) => unit.id)).toEqual([
      'u1',
      'u2',
      'u7',
      'u10',
      'u12',
      'u13',
      'u14',
      'u15',
      'u16',
      'u17',
      'u18',
    ]);
    // The carrier lives in the copied house and crews the copied cart; the sheep is in no group.
    expect(units.find((unit) => unit.id === 'u13')).toMatchObject({
      home: 'u12',
      crews: { vehicle: 'u14' },
    });
    expect(units.find((unit) => unit.id === 'u16')).not.toHaveProperty('group');
    expect(model.main.script.families).toEqual([{ kind: 'couple', woman: 'u15', man: 'u13' }]);
    expect(edit.left).toEqual({
      homes: 0,
      crews: 0,
      families: 1,
      groups: 1,
      names: 0,
      seatless: 0,
      unowned: 0,
    });
    // Both family links go with the wife, the sheep's group empties, seat 1's start moves.
    expect(edit.lost.units.map((unit) => unit.id)).toEqual(['u3', 'u4', 'u5', 'u6', 'u8', 'u9', 'u11']);
    expect(edit.lost).toMatchObject({ links: 2, groups: 1 });
    expect(edit.lost.starts).toEqual([
      { seat: 1, next: expect.objectContaining({ id: 'u18', ...HEADQUARTERS }) },
    ]);
    expect(regionLoses(edit.lost)).toBe(true);
    expect(canonicalScript(model.main.script)).toEqual(model.main.script);
  });

  it('elsewhere is one undo step back to every document byte for byte, and its redo the same paste', () => {
    const { model, history } = regionMap(RULES);
    const before = textsOf(model);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const edit = commit(model, history, paste(region, near(region)));
    // It lands on bare meadow: nothing is put out of the way.
    expect(regionLoses(edit.lost)).toBe(false);
    const { lanes, names } = model.main.terrain;
    const earth = names.roadKinds.indexOf(EARTH_ROAD);
    // The copied earth road node lands with the rest of the road.
    expect(lanes.roadKind.filter((kind) => kind === earth)).toHaveLength(2);
    const after = textsOf(model);
    expect(after).not.toEqual(before);
    expect(history.undo()?.name.key).toBe('terrain.steps.regionPasted');
    expect(textsOf(model)).toEqual(before);
    history.redo();
    expect(textsOf(model)).toEqual(after);
  });

  it.each([
    ['as copied', (region: Region) => region],
    ['mirrored left for right', (region: Region) => mirroredRegion(region, 'horizontal')],
    ['mirrored top for bottom', (region: Region) => mirroredRegion(region, 'vertical')],
    ['turned by half', halfTurnedRegion],
    ['turned by a quarter', quarterTurnedRegion],
  ] as const)(
    '%s onto ground the rules baked keeps every pattern the rules’ and every overlay the rule’s',
    (_, turn) => {
      const { model, history } = regionMap(RULES);
      const region = turn(copyRegion(model.main, REGION_BOX, RULES));
      commit(model, history, paste(region, near(region)));
      const { terrain } = model.main;
      // Every triangle holds the very pattern the rules give its place, and every cell nobody picked the
      // overlays the rule lays there.
      expect(misbaked(terrain, RULES, () => true)).toEqual([]);
      const picked = (column: number, row: number) =>
        terrain.lanes.picks[row * terrain.width + column] === IN_SET;
      expect(
        misruled(terrain, RULES, () => false).filter((layer) => {
          const [column = 0, row = 0] = layer.split(' ').map(Number);
          return !picked(column, row);
        }),
      ).toEqual([]);
    },
  );

  it('turned by a quarter puts every unit on its turned node under a fresh id, as one undo step', () => {
    const { model, history } = regionMap(RULES);
    const before = textsOf(model);
    const region = quarterTurnedRegion(copyRegion(model.main, REGION_BOX, RULES));
    const to = near(region);
    const edit = commit(model, history, paste(region, to));
    const pasted = model.main.script.units.slice(-region.units.length);
    expect(pasted.map(({ hx, hy }) => ({ hx, hy }))).toEqual(
      region.units.map(({ at }) => placedNode(to, ...regionSteps(region, at))),
    );
    expect(pasted.map((unit) => unit.kind)).toEqual(region.units.map(({ unit }) => unit.kind));
    expect(edit.step).toEqual({ key: 'terrain.steps.regionPasted', params: { columns: 14, rows: 16 } });
    // Nothing the turn resampled stays hand-picked.
    const box = placedBox(region, to);
    const { lanes, width } = model.main.terrain;
    for (let row = box.minRow; row <= box.maxRow; row++)
      for (let column = box.minCol; column <= box.maxCol; column++)
        expect(lanes.picks[row * width + column]).not.toBe(IN_SET);
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('turned by half keeps a hand-picked cell picked, its overlays on the turned corners', () => {
    const { model, history } = regionMap(RULES);
    const region = halfTurnedRegion(copyRegion(model.main, REGION_BOX, RULES));
    const to = near(region);
    commit(model, history, paste(region, to));
    const { lanes, width, names } = model.main.terrain;
    const box = placedBox(region, to);
    const record = names.transitions.indexOf('meadow 2');
    const picked: string[] = [];
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let column = box.minCol; column <= box.maxCol; column++) {
        const cell = row * width + column;
        if (lanes.picks[cell] !== IN_SET) continue;
        // A turned cell's triangles swap, and each pair names the diagonal or the corners the turn keeps.
        picked.push(`${lanes.transitionsA1[cell]} ${lanes.transitionsB1[cell]}`);
      }
    }
    expect(picked).toEqual(Array(3).fill(`${overlayValue(record, 4)} ${overlayValue(record, 1)}`));
  });

  it('as a move keeps its units’ ids and links, and takes its objects off the old place, whose ground stays', () => {
    const { model, history } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const materials = model.main.terrain.lanes.materials.slice();
    const to = near(region);
    commit(model, history, { region, from: REGION_BOX, to, objects: true });
    const { script, terrain } = model.main;
    expect(script.units.map((unit) => unit.id)).toEqual([
      'u1',
      'u2',
      'u3',
      'u4',
      'u5',
      'u6',
      'u7',
      'u8',
      'u9',
      'u10',
      'u11',
    ]);
    expect(script.families).toHaveLength(2);
    expect(script.units.find((unit) => unit.id === 'u8')).toHaveProperty('group', 'ga7');
    expect(terrain.lanes.objectType[nodeOf(model, 44, 34)]).toBe(NO_OBJECT);
    const source = placedBox(region, HERE);
    for (let row = source.minRow; row <= source.maxRow; row++)
      for (let column = source.minCol; column <= source.maxCol; column++)
        expect(terrain.lanes.materials[row * terrain.width + column]).toBe(
          materials[row * terrain.width + column],
        );
    expect(terrain.fish.map((shoal) => shoal.count).sort()).toEqual([3, 9]);
  });

  it('as a move mirrored on its way leaves exactly the old place, whose rows the mirror shifts', () => {
    const { model, history } = regionMap(RULES);
    // Stones on the nodes just past the region's west and east sides, which the move must not take.
    const edit = model.editTerrain(null);
    const stone = edit.nameIndex('objects', 'stone 01');
    const outside: number[] = [];
    for (const row of [REGION_BOX.minRow + 1, REGION_BOX.minRow + 2]) {
      const west = 2 * (REGION_BOX.minCol - 1) + (row & 1);
      const east = 2 * (REGION_BOX.maxCol + 1) + (row & 1);
      for (const hx of [west, west + 1, east - 1, east]) outside.push(nodeOf(model, hx, 2 * row));
    }
    for (const node of outside) edit.set('objectType', node, stone);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    const region = mirroredRegion(copyRegion(model.main, REGION_BOX, RULES), 'horizontal');
    const objects = model.main.terrain.lanes.objectType.filter((type) => type !== NO_OBJECT).length;
    commit(model, history, { region, from: REGION_BOX, to: near(region), objects: true });
    const { terrain } = model.main;
    // Every object of the old place stands, mirrored, at the new one; none is left behind and none
    // beside it goes.
    expect(outside.map((node) => terrain.lanes.objectType[node])).toEqual(outside.map(() => stone));
    expect(terrain.lanes.objectType.filter((type) => type !== NO_OBJECT)).toHaveLength(objects);
    expect(copyRegion(model.main, REGION_BOX, RULES).nodes.objects.at).toHaveLength(0);
  });

  it('leaves out the units of a seat the map no longer has, and takes the owner off its walls', () => {
    const { model, history } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    // Seat 1 goes after the copy, with its units, as a deletion of the seat takes them.
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        seats: script.seats.filter((entry) => entry.seat !== 1),
        units: script.units.filter((unit) => unit.seat !== 1),
      },
      ['seats'],
    );
    const to = near(region);
    const edit = commit(model, history, paste(region, to));
    expect(model.main.script.units.filter((unit) => unit.seat === 1)).toEqual([]);
    expect(edit.left).toMatchObject({ seatless: 1, unowned: 1 });
    const { lanes } = model.main.terrain;
    const walls = [...lanes.objectType].flatMap((type, node) =>
      model.main.terrain.names.objects[type] === 'wall 01' ? [lanes.objectOwner[node]] : [],
    );
    // The map's own wall keeps seat 1 as written; the pasted one stands without an owner.
    expect(walls.sort()).toEqual([1, NO_OWNER]);
  });

  it('as a move carries the units and walls of a seat the roster lacks, as they stand on the same map', () => {
    const { model, history } = regionMap(RULES);
    const { script } = model.main;
    const unlisted = script.seats.filter((entry) => entry.seat !== 1);
    model.setDocument(null, 'script', { ...script, seats: unlisted }, ['seats']);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const to = near(region);
    const carried = region.units.filter(({ unit }) => unit.seat === 1);
    expect(carried.length).toBeGreaterThan(0);
    commit(model, history, { region, from: REGION_BOX, to, objects: true });
    for (const { at, unit } of carried)
      expect(model.main.script.units).toContainEqual({
        ...unit,
        ...placedNode(to, ...regionSteps(region, at)),
      });
    const { lanes, names } = model.main.terrain;
    const owners = [...lanes.objectType].flatMap((type, node) =>
      names.objects[type] === 'wall 01' ? [lanes.objectOwner[node]] : [],
    );
    expect(owners).toEqual([1]);
  });

  it('pastes its objects in the tints they stood in', () => {
    const { model, history } = regionMap(RULES);
    const { lanes } = model.main.terrain;
    const tint = model.editTerrain(null);
    lanes.objectType.forEach((type, node) => {
      if (type !== NO_OBJECT) tint.set('objectTint', node, OBJECT_TINT);
    });
    tint.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const tinted = () => lanes.objectTint.filter((tint) => tint !== NEUTRAL_TINT).length;
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const copied = region.nodes.objects.at.length;
    expect(copied).toBeGreaterThan(0);
    const before = tinted();
    commit(model, history, paste(region, near(region)));
    expect(tinted()).toBe(before + copied);
  });

  it('as a cut takes the region’s units, objects and shoals off, says what goes, and leaves the ground', () => {
    const { model, history } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const ground = terrainText(model);
    const edit = commit(model, history, { region, from: REGION_BOX, to: null, objects: true });
    expect(edit.lost.starts).toEqual([{ seat: 1, next: null }]);
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u7', 'u10']);
    expect(model.main.terrain.fish.map((shoal) => shoal.count)).toEqual([9]);
    expect(model.main.terrain.lanes.objectType.filter((type) => type !== NO_OBJECT)).toHaveLength(0);
    history.undo();
    expect(terrainText(model)).toBe(ground);
  });

  it('without its objects lays the ground alone and leaves the map’s units, objects and shoals', () => {
    const { model, history } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const { script } = model.main;
    const objects = model.main.terrain.lanes.objectType.slice();
    const to = placeNear(region, HEADQUARTERS.hx + 30, HEADQUARTERS.hy + 20);
    const edit = commit(model, history, { ...paste(region, to), objects: false });
    expect(regionLoses(edit.lost)).toBe(false);
    expect(model.main.script).toBe(script);
    expect(model.main.terrain.lanes.objectType).toEqual(objects);
    expect(model.main.terrain.fish).toHaveLength(2);
  });
});

describe('refused region edits', () => {
  const refusal = (model: MapModel, request: RegionRequest) => {
    const edit = planRegionEdit(model, null, request, RULES, isHeadquarters);
    return 'refused' in edit ? edit.refused : null;
  };

  it('refuses a paste past the map’s edge, and one the shoals, units, ids or names do not fit', () => {
    const { model } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    expect(refusal(model, paste(region, placeNear(region, 0, 0)))).toBe('offMap');
    expect(refusal(model, paste(region, placeNear(region, 125, 120)))).toBe('offMap');
    const fits = paste(region, near(region));
    expect(refusal(model, fits)).toBeNull();

    const edit = model.editTerrain(null);
    while (model.main.terrain.fish.length < MAX_FISH_SWARMS) edit.addFish({ hx: 2, hy: 2, count: 1 });
    edit.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    expect(refusal(model, fits)).toBe('shoals');
    expect(refusal(model, { ...fits, objects: false })).toBeNull();

    const { script } = model.main;
    const person = { kind: 'person', seat: 0, profession: 'carrier', hx: 1, hy: 1 } as const;
    const crowd = (count: number, first: number) =>
      Array.from({ length: count }, (_, at) => ({ ...person, id: `u${first + at}` }) as const);
    const withUnits = (units: ScriptDocument['units']) => ScriptDocument.parse({ ...script, units });
    model.setDocument(null, 'script', withUnits([...script.units, ...crowd(1, 999_999_999)]), ['units']);
    const fresh = { ...fits, region: { ...region, fish: [] } };
    expect(refusal(model, fresh)).toBe('noFreeId');
    model.setDocument(
      null,
      'script',
      withUnits([...script.units, ...crowd(MAX_LONG_LIST_ENTRIES - script.units.length, 100)]),
      ['units'],
    );
    expect(refusal(model, fresh)).toBe('units');
    model.setDocument(null, 'script', script, ['units']);

    const naming = model.editTerrain(null);
    for (let at = model.main.terrain.names.objects.length; at < MAX_DICTIONARY_NAMES; at++)
      naming.nameIndex('objects', `kind ${at}`);
    naming.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    expect(
      refusal(model, {
        ...fresh,
        region: { ...region, fish: [], names: { ...region.names, objects: ['new kind'] } },
      }),
    ).toBe('names');
  });

  it('refuses a commit after another change of the map', () => {
    const { model, history } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    const edit = planRegionEdit(model, null, paste(region, near(region)), RULES, isHeadquarters);
    if ('refused' in edit) throw new Error(edit.refused);
    const change = model.editTerrain(null);
    change.set('elevation', 0, 1);
    change.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    expect(() => commitRegionEdit(model, history, RULES, edit)).toThrow(/other documents/);
  });
});

describe('a region pasted into a sub-map of another size', () => {
  /** The ground a new sub-map of the ruled map starts as. */
  const GROUND = 'mud 2x2';
  const subMapOf = (model: MapModel, history: History, side: number) => {
    const size = { width: side, height: side };
    const added = addSubMap(model, history, { size, ground: GROUND, title: `${side}` }, RULES);
    if ('refused' in added) throw new Error(added.refused);
    return added.subMap;
  };

  it('lands in the sub-map, leaves out the units of seats it lacks, and is refused where it is too small', () => {
    const { model, history } = regionMap(RULES);
    const { width, height } = model.main.terrain;
    const whole = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
    const region = copyRegion(model.main, whole, RULES);
    const small = subMapOf(model, history, MAP_SIDE.least);
    const large = subMapOf(model, history, width + height);
    const plan = (subMap: typeof small) =>
      planRegionEdit(model, subMap, paste(region, placeNear(region, width, height)), RULES, isHeadquarters);
    expect(MAP_SIDE.least).toBeLessThan(Math.max(width, height));
    expect(plan(small)).toEqual({ refused: 'offMap' });

    const main = model.main.script;
    const edit = plan(large);
    if ('refused' in edit) throw new Error(edit.refused);
    commitRegionEdit(model, history, RULES, edit);
    const { script, terrain } = scopeOf(model, large);
    // A new sub-map has no players, so only the region's wild units land there.
    expect(script.units.length).toBeGreaterThan(0);
    expect(script.units.every((unit) => unit.seat === 'wild')).toBe(true);
    expect(edit.left.seatless).toBeGreaterThan(0);
    expect(terrain.names.objects).toEqual(expect.arrayContaining([...region.names.objects]));
    expect(model.main.script).toBe(main);
    history.undo();
    expect(scopeOf(model, large).script.units).toEqual([]);
  });
});
