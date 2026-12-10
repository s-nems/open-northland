import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type FishShoal, type MapModel, movedTerrain, NO_OBJECT } from '../../src/model/index.js';
import {
  createObjectCounts,
  findHits,
  hiddenUnits,
  type LandscapeKind,
  type OwnedKindOf,
} from '../../src/objects/index.js';
import { JOB_OF } from '../fixtures/people.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 8;
const HEIGHT = 8;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
/** A map tall enough for its node rows to fill more than two bands of the census. */
const WIDE = 40;
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
const kind = (name: string, section: LandscapeKind['section']): LandscapeKind => ({
  name,
  section,
  part: null,
  ground: { anywhere: true, land: true, water: true },
  ownable: false,
  grows: false,
  chest: false,
  highest: 1,
  states: 1,
});
const KINDS = new Map([['tree', kind('tree', 'plants')]]);
/** A unit a seat owns counts under its kind and its trade. */
const OWNED: OwnedKindOf = (unit) => (unit.kind === 'person' ? `person:${JOB_OF(unit)}` : unit.kind);

/** Two trees, a decor the content lacks, a shoal, three deer, a person, a monster and a signpost of the
 *  open seat 0 and a person of the closed seat 1. */
function opened(): MapModel {
  const { model } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  const edit = model.editTerrain(null);
  const tree = edit.nameIndex('objects', 'tree');
  edit.set('objectType', 5 * NODE_WIDTH + 3, tree);
  edit.set('objectType', 1 * NODE_WIDTH + 9, tree);
  edit.set('objectType', 2 * NODE_WIDTH + 2, edit.nameIndex('objects', 'lost decor'));
  edit.addFish({ hx: 4, hy: 4, count: 3 });
  edit.finish(STEP);
  const { script } = model.main;
  const deer = (id: `u${number}`, hx: number, hy: number) =>
    ({ id, kind: 'animal', hx, hy, seat: 'wild', species: 'deer' }) as const;
  model.setDocument(
    null,
    'script',
    {
      ...script,
      seats: script.seats.map((entry) => (entry.seat === 1 ? { ...entry, control: 'none' } : entry)),
      units: [
        ...script.units,
        deer('u3', 6, 6),
        deer('u4', 7, 6),
        deer('u5', 0, 9),
        { id: 'u6', kind: 'monster', hx: 2, hy: 6, seat: 0, species: 'werewolf' },
        { id: 'u7', kind: 'signpost', hx: 4, hy: 6, seat: 0 },
      ],
    },
    ['units', 'seats'],
  );
  return model;
}

describe('the census of the map', () => {
  it('counts and finds shoals sharing a node once, and none off the lattice', () => {
    const model = opened();
    const edit = model.editTerrain(null);
    edit.addFish({ hx: 4, hy: 4, count: 9 });
    edit.finish(STEP);
    // A list the loader would refuse: the census still reads only the lattice.
    (model.main.terrain.fish as FishShoal[]).push({ hx: NODE_WIDTH, hy: 0, count: 2 });
    expect(createObjectCounts(model.main, KINDS, OWNED).census().sections.get('fish')).toBe(1);
    expect(findHits(model.main, KINDS, { by: 'kind', kind: { thing: 'shoal' } }, OWNED)).toEqual([
      { hx: 4, hy: 4 },
    ]);
  });

  it('counts each section, animals by head, monsters and signposts apart, and leaves out what a closed seat owns', () => {
    const census = createObjectCounts(opened().main, KINDS, OWNED).census();
    expect(Object.fromEntries(census.sections)).toEqual({
      plants: 2,
      ornaments: 1,
      fish: 1,
      animals: 3,
      people: 1,
      monsters: 1,
      signposts: 1,
    });
    expect(census.kinds).toEqual([
      { kind: { thing: 'landscape', name: 'tree' }, count: 2 },
      { kind: { thing: 'landscape', name: 'lost decor' }, count: 1 },
      { kind: { thing: 'shoal' }, count: 1 },
      { kind: { thing: 'herd', species: 'deer' }, count: 3 },
      { kind: { thing: 'owned', kind: 'person:carrier' }, count: 1 },
      { kind: { thing: 'owned', kind: 'monster' }, count: 1 },
      { kind: { thing: 'owned', kind: 'signpost' }, count: 1 },
    ]);
  });

  it('says how many units each closed seat owns, which the view leaves out', () => {
    const { main } = opened();
    expect(hiddenUnits(main.script)).toEqual(new Map([[1, 1]]));
    const open = {
      ...main.script,
      seats: main.script.seats.map((entry) => ({ ...entry, control: 'human' as const })),
    };
    expect(hiddenUnits(open)).toEqual(new Map());
  });

  it('finds every object of a kind, a section or a department in reading order', () => {
    const { main } = opened();
    const tree = { thing: 'landscape', name: 'tree' } as const;
    expect(findHits(main, KINDS, { by: 'kind', kind: tree }, OWNED)).toEqual([
      { hx: 9, hy: 1 },
      { hx: 3, hy: 5 },
    ]);
    expect(findHits(main, KINDS, { by: 'filter', filter: 'animals' }, OWNED)).toEqual([
      { hx: 6, hy: 6 },
      { hx: 7, hy: 6 },
      { hx: 0, hy: 9 },
    ]);
    // The person of seat 0 stands on (1, 1); seat 1 is closed.
    expect(findHits(main, KINDS, { by: 'filter', filter: 'people' }, OWNED)).toEqual([{ hx: 1, hy: 1 }]);
    expect(findHits(main, KINDS, { by: 'filter', filter: 'monsters' }, OWNED)).toEqual([{ hx: 2, hy: 6 }]);
    expect(findHits(main, KINDS, { by: 'filter', filter: 'buildings' }, OWNED)).toEqual([]);
    // „Przyroda” holds the trees, the shoal and the deer.
    expect(findHits(main, KINDS, { by: 'filter', filter: 'nature' }, OWNED)).toHaveLength(6);
    const carriers = { thing: 'owned', kind: 'person:carrier' } as const;
    expect(findHits(main, KINDS, { by: 'kind', kind: carriers }, OWNED)).toEqual([{ hx: 1, hy: 1 }]);
  });

  it('follows the edits it is told of, also across the rows its bands split the map at', () => {
    const { model } = openGround(uniformGround(WIDE, WIDE, 'meadow green', 'meadow 01'));
    const wide = WIDE * HALF_CELLS_PER_CELL;
    const counts = createObjectCounts(model.main, KINDS, OWNED);
    const told = model.listen((change) => {
      if (change.kind === 'nodes' && change.lane === 'objectType') counts.changed(change.box);
    });
    const trees = () => counts.census().sections.get('plants');
    const plant = (rows: readonly number[]) => {
      const edit = model.editTerrain(null);
      const tree = edit.nameIndex('objects', 'tree');
      for (const row of rows) edit.set('objectType', row * wide + row, tree);
      edit.finish(STEP);
    };
    plant([0, 40]);
    expect(trees()).toBe(2);
    // One edit over the rows either side of where one band ends and the next begins.
    plant([31, 32, 33]);
    expect(trees()).toBe(5);
    const edit = model.editTerrain(null);
    edit.set('objectType', 32 * wide + 32, NO_OBJECT);
    const change = edit.finish(STEP);
    expect(trees()).toBe(4);
    change?.revert();
    expect(trees()).toBe(5);
    told();
  });

  it('counts anew once a resize puts another terrain in place, and once its undo puts the old one back', () => {
    const model = opened();
    const counts = createObjectCounts(model.main, KINDS, OWNED);
    const trees = () => counts.census().sections.get('plants');
    expect(trees()).toBe(2);
    // Half the width, kept on the west: the tree at node (9, 1) is cut off.
    const frame = { width: WIDTH / 2, height: HEIGHT, west: 0, north: 0 };
    const change = model.replaceTerrain(null, movedTerrain(model.main.terrain, frame), STEP, {
      columns: 0,
      rows: 0,
    });
    expect(trees()).toBe(1);
    change.revert();
    expect(trees()).toBe(2);
  });
});
