// @vitest-environment jsdom

import { CHEST_TYPES, GROUND_WATER, MIN_OBJECT_LEVEL } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT, openMapModel } from '@open-northland/editor/model';
import {
  type ErasedObjects,
  freeNodes,
  landscapeKinds,
  replaceObjects,
} from '@open-northland/editor/objects';
import { groundLatticeOf, groundTable, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { createArmedMap, type MapPick } from '../../../../../src/editor/shell/map/armed.js';
import type { CatalogueEntry } from '../../../../../src/editor/stages/objects/catalogue/entries.js';
import type { GhostView } from '../../../../../src/editor/stages/objects/ghost.js';
import type { SownMark } from '../../../../../src/editor/stages/objects/marks.js';
import type { OwnedPlacing } from '../../../../../src/editor/stages/objects/owned/placing.js';
import { createPlaceTool } from '../../../../../src/editor/stages/objects/place/place-tool.js';
import { NOTHING_CLEARED, type ThingOn } from '../../../../../src/editor/stages/objects/replacing.js';
import type { HeldSignpost, SignpostSpot } from '../../../../../src/editor/view/signposts.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { WORLD } from '../../../support/players-stage.js';

/** The fixture's patterns: `meadow 01` walks, `water 01` is water. */
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
const KINDS = landscapeKinds({
  goods: [],
  landscape: [
    { typeId: 15, id: 'rock', maxValency: 6, allowedOnEverything: true },
    { typeId: 4, id: 'tree', maxValency: 3, allowedOnLand: true },
    { typeId: 30, id: 'mud_mine', maxValency: 4, allowedOnLand: true },
  ],
  landscapeGfx: [
    { editName: 'rock 01', logicType: 15, maxValency: 4, frames: [0, 1, 2, 3] },
    { editName: 'tree 01', logicType: 4, maxValency: 3, frames: [0, 1, 2] },
    { editName: 'clay mine 01', logicType: 30, maxValency: 4, frames: [0, 1, 2, 3] },
  ],
});
const ROCK = KINDS.get('rock 01');
const TREE = KINDS.get('tree 01');
/** The fixture's palisade post, as the content's wall row makes it: on land and on water, owned. */
const WALL = landscapeKinds({
  goods: [],
  landscape: [
    {
      typeId: 82,
      id: 'wall',
      maxValency: 100,
      allowedOnLand: true,
      allowedOnWater: true,
      playerIdAllowed: true,
    },
  ],
  landscapeGfx: [{ editName: 'wall 01', logicType: 82, maxValency: 100, frames: [0] }],
}).get('wall 01');
/** A closed wooden chest, as the content's chest row makes it. */
const CHEST = landscapeKinds({
  goods: [],
  landscape: [{ typeId: 85, id: 'chest_wooden', maxValency: 100, allowedOnLand: true }],
  landscapeGfx: [{ editName: 'chest wooden', logicType: 85, maxValency: 100, frames: [0] }],
}).get('chest wooden');
/** The fixture's node 2 holds its tree at level 3; node 0 holds nothing; node 4 lies under a building and node 20 holds a wall of seat 1. */
const TREE_NODE = { col: 2, row: 0 };
const FREE_NODE = { col: 0, row: 0 };
const BUILDING_NODE = { col: 4, row: 0 };
/** The fixture's person of seat 0 stands on node (1, 1), and its road runs over node (2, 1). */
const PERSON_NODE = { col: 1, row: 1 };
const ROAD_NODE = { col: 2, row: 1 };
const DRAWN_WALL = { x: 9, y: 9 };
/** The fixture's object on node (3, 1), which these tests count as ground cover a palisade stands over. */
const COVER = 'stone 01';
const COVER_NODE = { col: 3, row: 1 };
const CLICK = { alt: false, clientX: 0, clientY: 0 };
const ALT_CLICK = { ...CLICK, alt: true };

const SEARCH = { name: [], graphic: [], category: [] };
const DEER: CatalogueEntry = {
  thing: 'herd',
  species: 'deer',
  label: 'Jeleń',
  livestock: false,
  search: SEARCH,
};
const SHOAL: CatalogueEntry = { thing: 'shoal', label: 'Ławica ryb', search: SEARCH };
/** No settler walks node column 5 of the fixture, its water, nor the land node (2, 3). */
const UNWALKED_COLUMN = 5;
const UNWALKED_LAND = { col: 2, row: 3 };
/** The labels the tests' catalogue gives the graphics and the units it names. */
const LABELS: Readonly<Record<string, string>> = { 'tree 01': 'Drzewo 1', 'clay mine 01': 'Złoże gliny' };
const unitLabel = (unit: { readonly kind: string }) => (unit.kind === 'person' ? 'Tragarz' : 'Koszary');
/** The mouse line's word for a held drag of single placing. */
const HELD_KEY = 'przytrzymany i przeciągnięty stawia kolejne';
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;

/** The landscape and animal kinds these tests place never try a unit of a seat. */
const NO_OWNED: OwnedPlacing = {
  unitOf: () => ({ refusal: 'none' }),
  refusalAt: () => 'none',
  place: () => ({ refusal: 'none' }),
  restand: () => ({ refusal: 'none' }),
  scope: () => ({ refusal: 'none' }),
  refusalText: () => 'none',
  clearing: () => ({ cleared: NOTHING_CLEARED, refusal: 'none' }),
};

/** The tool over the fixture placing `placed` at `level`, with „Zastępuj” as `replaces` says, the world
 *  naming what `thingOn` does and units tried by `owned`, arming `arm` (by default a stand-in that keeps
 *  the pick). */
async function toolOver(
  arm?: (pick: MapPick) => void,
  release?: () => void,
  placed?: {
    readonly entry: CatalogueEntry;
    readonly level: number;
    readonly owner?: number;
    readonly refusal?: string;
  },
  replaces = false,
  thingOn: ThingOn = () => null,
  owned: OwnedPlacing = NO_OWNED,
) {
  if (ROCK === undefined) throw new Error('no rock kind');
  const words = (await loadEditorMessages('pol')).objects;
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const entry: CatalogueEntry = {
    thing: 'landscape',
    kind: ROCK,
    label: 'Skała',
    gameName: null,
    level: { kind: 'fixed' },
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 0,
    alike: null,
    drawnAs: null,
    wall: null,
    search: { name: [], graphic: [], category: [] },
  };
  const seen = {
    hints: [] as (string | null)[],
    keys: [] as string[],
    ghosts: [] as (GhostView | null)[],
    sowing: [] as (readonly SownMark[] | null)[],
    took: [] as unknown[],
    toasts: [] as string[],
    pick: null as MapPick | null,
    putDowns: 0,
    /** What the map tells of a held signpost's node, and the signposts the tool held. */
    spot: null as SignpostSpot | null,
    held: [] as (HeldSignpost | null)[],
    spotListeners: [] as (() => void)[],
  };
  const tool = createPlaceTool({
    words,
    model,
    scope: model.main,
    history,
    grounds: GROUNDS,
    free: freeNodes(model.main, (hx, hy) => hx === BUILDING_NODE.col && hy === BUILDING_NODE.row),
    owned,
    ownedAt: () => null,
    map: {
      arm: (pick) => {
        seen.pick = pick;
        arm?.(pick);
      },
      release: () => release?.(),
      showPlace: () => {},
      prepareTribe: () => {},
      canvas: document.createElement('canvas'),
      nodeAt: (x, y) => ({ col: x, row: y }),
      worldAt: (x, y) => ({ x, y }),
      lift: { maxLift: 0, liftAtNode: () => 0 },
      setMouse(mouse) {
        seen.hints.push(mouse?.left ?? null);
        seen.keys = mouse?.keys.map((key) => key.does) ?? [];
      },
      tool: () => {},
      reveal: () => {},
      shownNodes: () => null,
      ghost: (view) => seen.ghosts.push(view),
      signposts: {
        hold(held) {
          seen.held.push(held);
          return held?.at == null ? null : seen.spot;
        },
        listen(listener) {
          seen.spotListeners.push(listener);
          return () => {};
        },
      },
      buildingAt: (hx, hy) => (hx === BUILDING_NODE.col && hy === BUILDING_NODE.row ? 'Koszary' : null),
      buildingOn: () => null,
      unitAt: () => null,
      unitOfEntity: () => null,
      units: { hover: () => {}, hold: () => {} },
      world: () => WORLD,
      // The pointer at client point (9, 9) is on the wall of node 20.
      objectAt: (x, y) => (x === DRAWN_WALL.x && y === DRAWN_WALL.y ? { col: 2, row: 3 } : null),
      walkable: (hx, hy) => hx !== UNWALKED_COLUMN && !(hx === UNWALKED_LAND.col && hy === UNWALKED_LAND.row),
      ownerColour: () => 0,
      spaceGrabs: () => false,
      armed: () => false,
      outline: () => {},
      marks: {
        erasing: () => {},
        found: () => {},
        selected: () => {},
        rectangle: () => {},
        shoals: () => {},
        sowing: (marks) => seen.sowing.push(marks),
        sown: () => {},
        links: () => {},
      },
      centreOn: () => {},
      scale: () => 1,
    },
    sprite: async () => null,
    labelOf: (name) => LABELS[name] ?? name,
    amount: () => null,
    toast: (text: string) => seen.toasts.push(text),
    placing: () => ({
      entry,
      level: 4,
      ...placed,
      owner: placed?.owner ?? null,
      refusal: placed?.refusal ?? null,
    }),
    linePosts: new Set(['wall 01']),
    wallCover: new Set([COVER]),
    replaces: () => replaces,
    thingOn,
    kinds: KINDS,
    unitLabel,
    // A replacement asks nothing here; the stage asks about the units it takes off.
    replace({ cleared, step, place, placed, failed }) {
      if (replaceObjects(model, history, null, cleared, { name: step, stage: 'objects' }, place)) placed();
      else failed();
    },
    keys: () => [{ inputs: [{ key: 'R' }], does: 'następny wariant' }],
    took: (taken) => seen.took.push(taken),
    putDown: () => {
      seen.putDowns++;
    },
  });
  return { tool, model, history, seen };
}

async function armedTool(
  placed?: Parameters<typeof toolOver>[2],
  ...rest: [replaces?: boolean, thingOn?: ThingOn, owned?: OwnedPlacing]
) {
  const opened = await toolOver(undefined, undefined, placed, ...rest);
  opened.tool.arm();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the tool armed nothing');
  return { ...opened, pick };
}

/** A landscape kind as the catalogue lists it, labelled `label`. */
function landscapeEntry(kind: typeof ROCK, label: string): CatalogueEntry {
  if (kind === undefined) throw new Error('no such kind');
  return {
    thing: 'landscape',
    kind,
    label,
    gameName: null,
    level: { kind: 'fixed' },
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 0,
    alike: null,
    drawnAs: null,
    wall: null,
    search: SEARCH,
  };
}

/** The headquarters of seat 0, whose trial clears `cleared` and stands it as unit `u9` on the script
 *  `script` reads, refusing it over anything less, and its kind as the catalogue lists it. */
function buildingOver(
  cleared: ErasedObjects,
  script: () => ScriptDocument | undefined,
): { readonly owned: OwnedPlacing; readonly entry: CatalogueEntry } {
  const building = { kind: 'building', seat: 0, houseType: 'hq', set: 'viking' } as const;
  return {
    owned: {
      ...NO_OWNED,
      unitOf: () => building,
      refusalAt: (_unit, _at, over) => (over === undefined ? 'zajęte: Drzewo 1' : null),
      clearing: () => ({ cleared, refusal: null }),
      place: (unit, at, over) => {
        const held = script();
        if (over !== cleared || held === undefined) return { refusal: 'zajęte: Drzewo 1' };
        const placed = { ...unit, ...at, id: 'u9' } as const;
        return { script: { ...held, units: [...held.units, placed] }, placed: [placed] };
      },
    },
    entry: {
      thing: 'owned',
      kind: 'building',
      slug: 'hq',
      group: null,
      tribe: 'viking',
      people: 'Wikingowie',
      label: 'Kwatera',
      house: { houseType: 'hq', set: 'viking' },
      looks: 1,
      search: SEARCH,
    },
  };
}

describe('the place tool', () => {
  it('shows the ghost with the reason where a click places nothing, and the hint says it', async () => {
    const { pick, seen } = await armedTool();
    pick.hovering?.(TREE_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('zajęte: Drzewo 1');
    expect(seen.hints.at(-1)).toBe('nic nie stawia: zajęte: Drzewo 1');
    pick.hovering?.(BUILDING_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('zajęte: Koszary');
    pick.hovering?.(PERSON_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('tu stoi człowiek, zwierzę albo wehikuł');
    pick.hovering?.(ROAD_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('tu biegnie droga');
    pick.hovering?.({ col: -2, row: 0 }, true);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([
      'poza mapą',
      'nic nie stawia: poza mapą',
    ]);
    pick.hovering?.(FREE_NODE, false);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([null, 'stawia: Skała']);
  });

  it('places one undo step a click, hides the ghost over it until the pointer moves or the history steps', async () => {
    const { model, history, pick, seen } = await armedTool();
    pick.hovering?.(FREE_NODE, false);
    pick.picked(FREE_NODE, 0, CLICK);
    const { lanes, names } = model.main.terrain;
    expect([names.objects[lanes.objectType[0] ?? NO_OBJECT], lanes.objectLevel[0]]).toEqual(['rock 01', 4]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.place', params: { kind: 'Skała' } });
    // The hint says what a click there does now, the ghost waits for the pointer to leave.
    expect([seen.ghosts.at(-1), seen.hints.at(-1)]).toEqual([null, 'nic nie stawia: zajęte: rock 01']);
    pick.picked(TREE_NODE, 0, CLICK);
    pick.picked(BUILDING_NODE, 0, CLICK);
    expect([lanes.objectType[2], lanes.objectType[4]]).toEqual([0, NO_OBJECT]);
    // A click that placed nothing says why, as the ghost did before it.
    expect(seen.toasts.slice(-2)).toEqual([
      'Nic tu nie stanęło: zajęte: Drzewo 1.',
      'Nic tu nie stanęło: zajęte: Koszary.',
    ]);
    history.undo();
    expect([lanes.objectType[0], history.nextUndo, seen.ghosts.at(-1)?.refusal]).toEqual([
      NO_OBJECT,
      null,
      null,
    ]);
  });

  it('places over whatever object stands with „Zastępuj”, a clay deposit too, as one undo step, saying so first', async () => {
    const { model, history, pick, seen } = await armedTool(
      { entry: landscapeEntry(TREE, 'Drzewo'), level: 3 },
      true,
    );
    const { lanes, names } = model.main.terrain;
    const nameAt = (node: number) => [
      names.objects[lanes.objectType[node] ?? NO_OBJECT],
      lanes.objectLevel[node],
    ];
    const edit = model.editTerrain(null);
    edit.set('objectType', 0, edit.nameIndex('objects', 'clay mine 01'));
    edit.set('objectLevel', 0, 2);
    edit.finish(STEP);
    pick.hovering?.(FREE_NODE, false);
    const ghost = seen.ghosts.at(-1);
    expect([ghost?.refusal, ghost?.note, ghost?.warns, seen.hints.at(-1)]).toEqual([
      null,
      'zastąpi: Złoże gliny',
      false,
      'stawia: Drzewo zamiast: Złoże gliny',
    ]);
    pick.picked(FREE_NODE, 0, CLICK);
    expect(nameAt(0)).toEqual(['tree 01', 3]);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.replace',
      params: { kind: 'Drzewo', old: 'Złoże gliny' },
    });
    // The very same object again changes nothing.
    expect(seen.hints.at(-1)).toBe('nic nie stawia: zajęte: Drzewo 1');
    history.undo();
    expect(nameAt(0)).toEqual(['clay mine 01', 2]);
  });

  it('takes off the person and the building standing there with „Zastępuj”, warning first, but never the road', async () => {
    const barracks = {
      id: 'u5',
      kind: 'building',
      seat: 1,
      houseType: 'barracks',
      set: 'viking',
      hx: 4,
      hy: 0,
    } as const;
    const thingOn: ThingOn = (hx, hy) =>
      hx === BUILDING_NODE.col && hy === BUILDING_NODE.row ? { kind: 'unit', id: barracks.id } : null;
    const { model, history, pick, seen } = await armedTool(undefined, true, thingOn);
    model.setDocument(
      null,
      'script',
      { ...model.main.script, units: [...model.main.script.units, barracks] },
      ['units'],
    );
    const units = model.main.script.units;
    // The person of seat 1 stands on node (4, 2), off the road.
    const person = { col: 4, row: 2 };
    for (const [at, thing] of [
      [person, 'Tragarz'],
      [BUILDING_NODE, 'Koszary'],
    ] as const) {
      pick.hovering?.(at, false);
      const ghost = seen.ghosts.at(-1);
      expect([ghost?.refusal, ghost?.note, ghost?.warns]).toEqual([null, `zastąpi: ${thing}`, true]);
    }
    // The person of seat 0 stands on the road, which keeps its node.
    pick.hovering?.(PERSON_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('tu biegnie droga');
    pick.picked(person, 0, CLICK);
    const node = person.row * 6 + person.col;
    expect(model.main.terrain.names.objects[model.main.terrain.lanes.objectType[node] ?? NO_OBJECT]).toBe(
      'rock 01',
    );
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u5']);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.replace',
      params: { kind: 'Skała', old: 'Tragarz' },
    });
    history.undo();
    expect([model.main.script.units, model.main.terrain.lanes.objectType[node]]).toEqual([units, NO_OBJECT]);
  });

  it('places a building over two trees and a person, warning first, and takes off exactly those in one step', async () => {
    // The fixture's tree on node 2, another on node 0 and the person of seat 1.
    const cleared = {
      ...NOTHING_CLEARED,
      nodes: new Set([0, TREE_NODE.col]),
      units: new Set(['u2' as const]),
    };
    let opened: MapModel | undefined;
    const { owned, entry } = buildingOver(cleared, () => opened?.main.script);
    const { model, history, pick, seen } = await armedTool(
      { entry, level: 0, owner: 0 },
      true,
      () => null,
      owned,
    );
    opened = model;
    const edit = model.editTerrain(null);
    edit.set('objectType', 0, edit.nameIndex('objects', 'tree 01'));
    edit.finish(STEP);
    const { lanes, names } = model.main.terrain;
    const state = () => [
      [...lanes.objectType].flatMap((type, node) =>
        type === NO_OBJECT ? [] : [[node, names.objects[type]]],
      ),
      model.main.script.units.map((unit) => unit.id),
    ];
    const before = state();
    pick.hovering?.(TREE_NODE, false);
    const ghost = seen.ghosts.at(-1);
    expect([ghost?.refusal, ghost?.note, ghost?.warns]).toEqual([null, 'zastąpi: 2 rośliny, 1 osoba', true]);
    pick.picked(TREE_NODE, 0, CLICK);
    const after = [
      [
        [9, 'stone 01'],
        [20, 'wall 01'],
      ],
      ['u1', 'u9'],
    ];
    expect(state()).toEqual(after);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.replace',
      params: { kind: 'Kwatera', old: '2 rośliny, 1 osoba' },
    });
    history.undo();
    expect(state()).toEqual(before);
    history.redo();
    expect(state()).toEqual(after);
  });

  it('says why when the placement after a replacement places nothing, and takes nothing off', async () => {
    const cleared = { ...NOTHING_CLEARED, nodes: new Set([TREE_NODE.col]) };
    const { owned, entry } = buildingOver(cleared, () => undefined);
    const { model, history, pick, seen } = await armedTool({ entry, level: 0, owner: 0 }, true, () => null, {
      ...owned,
      place: () => ({ refusal: 'brak miejsca' }),
    });
    pick.picked(TREE_NODE, 0, CLICK);
    expect([
      seen.toasts.at(-1),
      history.nextUndo,
      model.main.terrain.lanes.objectType[TREE_NODE.col],
    ]).toEqual(['Nic tu nie stanęło: brak miejsca.', null, 0]);
  });

  it('shows a herd over what it replaces where the click puts it, its first animal on that node', async () => {
    // The wall of seat 1 on node (2, 3) keeps animals off it.
    const wall = UNWALKED_LAND.row * 6 + UNWALKED_LAND.col;
    const thingOn: ThingOn = (hx, hy) =>
      hx === UNWALKED_LAND.col && hy === UNWALKED_LAND.row ? { kind: 'object', node: wall } : null;
    const { model, pick, seen } = await armedTool({ entry: DEER, level: 2 }, true, thingOn);
    pick.hovering?.(UNWALKED_LAND, false);
    const ghost = seen.ghosts.at(-1);
    expect([ghost?.refusal, ghost?.note, ghost?.others.length]).toEqual([null, 'zastąpi: wall 01', 1]);
    pick.picked(UNWALKED_LAND, 0, CLICK);
    const deer = model.main.script.units.filter((unit) => unit.kind === 'animal');
    expect(deer.map(({ hx, hy }) => ({ hx, hy }))).toEqual([
      { hx: UNWALKED_LAND.col, hy: UNWALKED_LAND.row },
      ...(ghost?.others ?? []),
    ]);
    expect(model.main.terrain.lanes.objectType[wall]).toBe(NO_OBJECT);
  });

  it('takes the kind, level and owner of the object drawn under Alt + click, else of the node’s', async () => {
    const { model, pick, seen } = await armedTool();
    pick.picked(TREE_NODE, 0, ALT_CLICK);
    pick.picked(FREE_NODE, 0, { ...ALT_CLICK, clientX: DRAWN_WALL.x, clientY: DRAWN_WALL.y });
    expect(seen.took).toEqual([
      { thing: 'landscape', name: 'tree 01', level: 3, owner: null },
      { thing: 'landscape', name: 'wall 01', level: 100, owner: 1 },
    ]);
    expect(model.main.terrain.lanes.objectType[0]).toBe(NO_OBJECT);
  });

  it('places a chest holding the contents type chosen, which Alt + click takes back as its number', async () => {
    const base = landscapeEntry(CHEST, 'Skrzynia');
    if (base.thing !== 'landscape') throw new Error('no chest entry');
    const entry: CatalogueEntry = { ...base, level: { kind: 'chest', chest: 'wooden' } };
    const { model, pick, seen } = await armedTool({ entry, level: CHEST_TYPES.wolves });
    pick.picked(FREE_NODE, 0, CLICK);
    const { lanes } = model.main.terrain;
    expect([lanes.objectLevel[0], lanes.objectChest[0]]).toEqual([MIN_OBJECT_LEVEL, CHEST_TYPES.wolves]);
    pick.picked(FREE_NODE, 0, ALT_CLICK);
    expect(seen.took).toEqual([
      { thing: 'landscape', name: 'chest wooden', level: CHEST_TYPES.wolves, owner: null },
    ]);
  });

  it('places a herd round the node clicked as one step, and refuses water and a node no animal walks', async () => {
    const { model, history, pick, seen } = await armedTool({ entry: DEER, level: 2 });
    pick.hovering?.({ col: UNWALKED_COLUMN, row: 1 }, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('zwierzęta tylko na lądzie');
    pick.hovering?.(UNWALKED_LAND, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('tu nie da się dojść');
    pick.picked(UNWALKED_LAND, 0, CLICK);
    expect(history.nextUndo).toBeNull();
    pick.hovering?.(FREE_NODE, false);
    // The ghost marks the node of the second animal beside its own.
    expect(seen.ghosts.at(-1)?.others).toHaveLength(1);
    pick.picked(FREE_NODE, 0, CLICK);
    const deer = model.main.script.units.filter((unit) => unit.kind === 'animal');
    expect(deer.map((unit) => [unit.hx, unit.hy])[0]).toEqual([FREE_NODE.col, FREE_NODE.row]);
    expect(deer).toHaveLength(2);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.herd',
      params: { kind: 'Jeleń', count: 2 },
    });
    pick.picked({ col: 3, row: 3 }, 0, ALT_CLICK);
    pick.picked(FREE_NODE, 0, ALT_CLICK);
    expect(seen.took).toEqual([
      { thing: 'shoal', count: 4 },
      { thing: 'herd', species: 'deer', owner: null },
    ]);
  });

  it("places a herd as the chosen player's and takes that owner back with Alt + click", async () => {
    const { model, pick, seen } = await armedTool({ entry: DEER, level: 2, owner: 1 });
    pick.picked(FREE_NODE, 0, CLICK);
    const deer = model.main.script.units.filter((unit) => unit.kind === 'animal');
    expect(deer.map((unit) => unit.seat)).toEqual([1, 1]);
    pick.picked(FREE_NODE, 0, ALT_CLICK);
    expect(seen.took).toEqual([{ thing: 'herd', species: 'deer', owner: 1 }]);
  });

  it('says at the pointer and after placing how many of a herd fit where fewer do', async () => {
    const { model, pick, seen } = await armedTool({ entry: DEER, level: 20 });
    pick.hovering?.(FREE_NODE, false);
    const fits = (seen.ghosts.at(-1)?.others.length ?? 0) + 1;
    expect(fits).toBeLessThan(20);
    expect(seen.ghosts.at(-1)?.amount?.text).toBe(`${fits} z 20`);
    pick.picked(FREE_NODE, 0, CLICK);
    expect(model.main.script.units.filter((unit) => unit.kind === 'animal')).toHaveLength(fits);
    expect(seen.toasts.at(-1)).toBe(`Zmieściło się ${fits} z 20 zwierząt: wokół nie ma więcej wolnej ziemi.`);
  });

  it('places a shoal on water, and refuses one on land, on a shoal and past the 500th', async () => {
    const { model, history, pick, seen } = await armedTool({ entry: SHOAL, level: 7 });
    const { terrain } = model.main;
    const ground = { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
    const { kinds } = groundLatticeOf(terrain.width, terrain.height, ground, GROUNDS);
    const nodeWidth = terrain.width * 2;
    const water = [...kinds.keys()]
      .filter((node) => kinds[node] === GROUND_WATER)
      .map((node) => ({ col: node % nodeWidth, row: Math.floor(node / nodeWidth) }))
      .filter(({ col, row }) => !terrain.fish.some((shoal) => shoal.hx === col && shoal.hy === row));
    const [open, last] = water;
    if (open === undefined || last === undefined) throw new Error('the fixture holds water');
    pick.hovering?.(FREE_NODE, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('ryby tylko na wodzie');
    pick.hovering?.({ col: 3, row: 3 }, false);
    expect(seen.ghosts.at(-1)?.refusal).toBe('zajęte: Ławica ryb');
    pick.picked(open, 0, CLICK);
    expect(terrain.fish.at(-1)).toEqual({ hx: open.col, hy: open.row, count: 7 });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.shoal', params: { count: 7 } });
    const edit = model.editTerrain(null);
    while (terrain.fish.length < 500) edit.addFish({ hx: open.col, hy: open.row, count: 1 });
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    pick.hovering?.(last, false);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([
      'na mapie jest już 500 ławic',
      'nic nie stawia: na mapie jest już 500 ławic',
    ]);
  });

  it('stays armed with its ghost and its clicks when armed again on the shell’s armed map', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const canvas = document.body.appendChild(document.createElement('canvas'));
    canvas.setPointerCapture = () => {};
    const shell = (await loadEditorMessages('pol')).shell;
    const map = createArmedMap({
      words: shell,
      view,
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      spaceGrabs: () => false,
      armed: () => {},
      hint: () => {},
    });
    const { tool, model, seen } = await toolOver(
      (pick) => map.arm(pick),
      () => map.release(),
    );
    tool.arm();
    tool.arm();
    map.hover(FREE_NODE, false);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1), seen.putDowns]).toEqual([
      null,
      'stawia: Skała',
      0,
    ]);
    const press = (type: string) =>
      canvas.dispatchEvent(
        new MouseEvent(type, { clientX: FREE_NODE.col, clientY: FREE_NODE.row, button: 0 }),
      );
    press('pointerdown');
    press('pointerup');
    expect(model.main.terrain.lanes.objectType[0]).not.toBe(NO_OBJECT);
    document.body.replaceChildren();
  });

  it('places another on each node a held drag reaches a cell clear of those before, all one undo step', async () => {
    const { model, history, pick, seen } = await armedTool();
    const row = 2;
    pick.hovering?.({ col: 0, row }, false);
    pick.dragging?.({ col: 0, row }, 0);
    // The pointer jumps past nodes, whose way is tried node by node; a unit stands on node (4, 2).
    pick.hovering?.({ col: 1, row }, false);
    pick.hovering?.({ col: 5, row }, false);
    pick.picked({ col: 5, row }, 0, CLICK);
    const { lanes, width } = model.main.terrain;
    const rocks = [0, 1, 2, 3, 4, 5].filter((col) => lanes.objectType[row * width * 2 + col] !== NO_OBJECT);
    expect(rocks).toEqual([0, 2, 5]);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.places',
      params: { kind: 'Skała', count: 3 },
    });
    expect(seen.toasts).toEqual([]);
    history.undo();
    expect([rocks.map((col) => lanes.objectType[row * width * 2 + col]), history.nextUndo]).toEqual([
      [NO_OBJECT, NO_OBJECT, NO_OBJECT],
      null,
    ]);
  });

  it('places over what stands along a held drag with „Zastępuj”, all one undo step', async () => {
    const { model, history, pick } = await armedTool(undefined, true);
    const { objectType } = model.main.terrain.lanes;
    const before = objectType[TREE_NODE.col];
    pick.dragging?.(FREE_NODE, 0);
    pick.hovering?.(TREE_NODE, false);
    pick.picked(TREE_NODE, 0, CLICK);
    expect(objectType[TREE_NODE.col]).toBe(objectType[0]);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.places',
      params: { kind: 'Skała', count: 2 },
    });
    history.undo();
    expect([objectType[0], objectType[TREE_NODE.col]]).toEqual([NO_OBJECT, before]);
  });

  it('takes a held press back when the right button joins it, and says why a press that placed nothing did', async () => {
    const { model, history, pick, seen } = await armedTool();
    pick.dragging?.(FREE_NODE, 0);
    pick.hovering?.({ col: 2, row: 2 }, false);
    pick.dropped?.();
    const { objectType } = model.main.terrain.lanes;
    expect([objectType[0], history.nextUndo, seen.putDowns]).toEqual([NO_OBJECT, null, 0]);
    pick.dragging?.(TREE_NODE, 0);
    pick.picked(TREE_NODE, 0, CLICK);
    expect([history.nextUndo, seen.toasts]).toEqual([null, ['Nic tu nie stanęło: zajęte: Drzewo 1.']]);
  });

  it('takes a held press back on Esc and stays armed, naming the keys that take it back meanwhile', async () => {
    const { model, history, pick, seen } = await armedTool();
    pick.dragging?.(FREE_NODE, 0);
    expect(seen.keys).toEqual(['przerywa pociągnięcie']);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect([model.main.terrain.lanes.objectType[0], history.nextUndo, seen.putDowns]).toEqual([
      NO_OBJECT,
      null,
      0,
    ]);
    expect(seen.keys).toContain(HELD_KEY);
  });

  it('ends a held press whose button came up unseen, keeping what it placed, and places no more', async () => {
    const { model, history, pick } = await armedTool();
    pick.dragging?.(FREE_NODE, 0);
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }));
    pick.hovering?.({ col: 2, row: 2 }, false);
    const { objectType } = model.main.terrain.lanes;
    const width = model.main.terrain.width * 2;
    expect([objectType[0] !== NO_OBJECT, objectType[2 * width + 2], history.nextUndo?.name.key]).toEqual([
      true,
      NO_OBJECT,
      'objects.steps.place',
    ]);
  });

  it('names its keys and the choice’s on the mouse line, says it takes the kind while Alt is held, and says nothing once put down', async () => {
    const { pick, seen } = await armedTool();
    pick.hovering?.(FREE_NODE, false);
    expect(seen.keys).toEqual(['pobiera rodzaj', HELD_KEY, 'następny wariant']);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt' }));
    expect([seen.hints.at(-1), seen.ghosts.at(-1), seen.keys]).toEqual([
      'pobiera rodzaj',
      null,
      [HELD_KEY, 'następny wariant'],
    ]);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
    expect(seen.hints.at(-1)).toBe('stawia: Skała');
    pick.cancelled();
    expect([seen.hints.at(-1), seen.putDowns]).toEqual([null, 1]);
  });

  it('follows the pointer, not the node it left, when armed again after being put down', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const shell = (await loadEditorMessages('pol')).shell;
    const map = createArmedMap({
      words: shell,
      view,
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      spaceGrabs: () => false,
      armed: () => {},
      hint: () => {},
    });
    const { tool, seen } = await toolOver(
      (pick) => map.arm(pick),
      () => map.release(),
    );
    map.hover(TREE_NODE, false);
    tool.arm();
    expect(seen.ghosts.at(-1)?.hx).toBe(TREE_NODE.col);
    tool.release();
    map.hover(FREE_NODE, false);
    tool.arm();
    expect([seen.ghosts.at(-1)?.hx, seen.ghosts.at(-1)?.refusal]).toEqual([FREE_NODE.col, null]);
    tool.release();
    map.hover(null, false);
    tool.arm();
    expect(seen.ghosts.at(-1)).toBeNull();
    document.body.replaceChildren();
  });

  it('refuses where what was chosen takes nothing, before the node’s own rules, and off the map', async () => {
    const { model, pick, seen } = await armedTool({
      entry: DEER,
      level: 1,
      refusal: 'drzewa nie rosną w wodzie',
    });
    pick.hovering?.(FREE_NODE, false);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([
      'drzewa nie rosną w wodzie',
      'nic nie stawia: drzewa nie rosną w wodzie',
    ]);
    pick.picked(FREE_NODE, 0, CLICK);
    expect(model.main.script.units.filter((unit) => unit.kind === 'animal')).toHaveLength(0);
    pick.hovering?.({ col: -2, row: 0 }, true);
    pick.picked({ col: -2, row: 0 }, 0, CLICK);
    expect(seen.toasts.slice(-2)).toEqual([
      'Nic tu nie stanęło: drzewa nie rosną w wodzie.',
      'Nic tu nie stanęło: poza mapą.',
    ]);
  });

  it('tells under a held signpost what a player could not do there, as the answer lands, and puts it down with the tool', async () => {
    const owned: OwnedPlacing = {
      ...NO_OWNED,
      unitOf: () => ({ kind: 'signpost', seat: 1 }),
      refusalAt: () => null,
    };
    const entry: CatalogueEntry = {
      thing: 'owned',
      kind: 'signpost',
      slug: '',
      group: null,
      tribe: '',
      people: '',
      house: null,
      looks: 0,
      label: 'Drogowskaz',
      search: SEARCH,
    };
    const { tool, pick, seen } = await armedTool({ entry, level: 0, owner: 1 }, false, () => null, owned);
    const note = () => [seen.ghosts.at(-1)?.refusal, seen.ghosts.at(-1)?.note, seen.ghosts.at(-1)?.warns];
    pick.hovering?.(FREE_NODE, false);
    expect(seen.held.at(-1)).toEqual({ seat: 1, at: FREE_NODE });
    expect(note()).toEqual([null, null, false]);
    // The game's verdict lands after the pointer reached the node.
    seen.spot = { fits: false, near: 3 };
    for (const listener of seen.spotListeners) listener();
    expect(note()).toEqual([
      null,
      'za blisko drogowskazu tego gracza: odstęp 3, w grze co najmniej 16 hexów',
      true,
    ]);
    seen.spot = { fits: false, near: null };
    pick.hovering?.(TREE_NODE, false);
    expect(note()).toEqual([null, 'w grze gracz nie postawiłby tu drogowskazu', false]);
    seen.spot = { fits: true, near: null };
    pick.hovering?.(FREE_NODE, false);
    expect(note()).toEqual([null, null, false]);
    tool.release();
    expect(seen.held.at(-1)).toBeNull();
  });

  it('draws nothing more once disposed, as the stage ends', async () => {
    const { tool, pick, seen } = await armedTool();
    tool.dispose();
    const drawn = [seen.ghosts.length, seen.hints.length];
    pick.hovering?.(FREE_NODE, false);
    tool.refresh();
    expect([seen.ghosts.length, seen.hints.length]).toEqual(drawn);
  });
});

/** The palisade as the catalogue lists it, laid for seat 1, whose wall stands on node (2, 3). */
function palisade(): { readonly entry: CatalogueEntry; readonly level: number; readonly owner: number } {
  if (WALL === undefined) throw new Error('no wall kind');
  const entry: CatalogueEntry = {
    thing: 'landscape',
    kind: WALL,
    label: 'Palisada',
    gameName: 'Palisada',
    level: { kind: 'fixed' },
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 1,
    alike: null,
    drawnAs: null,
    wall: 'built',
    search: SEARCH,
  };
  return { entry, level: WALL.highest, owner: 1 };
}

/** The nodes of row `row` from column `from` to column `to`, as the line tool walks a row. */
const rowNodes = (row: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => ({ col: from + at, row }));

describe('a run of palisade', () => {
  it('lays a drag as one undo step of the posts it takes, passing the owner’s own wall', async () => {
    const { model, history, pick, seen } = await armedTool(palisade());
    const [start, ...rest] = rowNodes(3, 0, 5);
    const end = rest.at(-1);
    if (start === undefined || end === undefined) throw new Error('no run');
    pick.hovering?.(start, false);
    pick.dragging?.(start, 0);
    pick.hovering?.(end, false);
    // Every node but the standing wall shows a ghost, none refused, and the pointer counts them.
    expect(seen.sowing.at(-1)?.map(({ hx, refused }) => [hx, refused])).toEqual([
      [0, false],
      [1, false],
      [3, false],
      [4, false],
      [5, false],
    ]);
    expect([seen.ghosts.at(-1)?.note, seen.hints.at(-1)]).toEqual(['5 × Palisada', 'stawia: 5 × Palisada']);
    expect(model.main.terrain.lanes.objectType[18]).toBe(NO_OBJECT);
    pick.picked(start, 0, CLICK);
    const { lanes, names } = model.main.terrain;
    const laid = [18, 19, 21, 22, 23];
    expect(
      laid.map((node) => [names.objects[lanes.objectType[node] ?? NO_OBJECT], lanes.objectOwner[node]]),
    ).toEqual(laid.map(() => ['wall 01', 1]));
    expect([history.nextUndo?.name, seen.sowing.at(-1)]).toEqual([
      { key: 'objects.steps.run', params: { kind: 'Palisada', count: 5 } },
      null,
    ]);
    history.undo();
    expect(laid.map((node) => lanes.objectType[node])).toEqual(laid.map(() => NO_OBJECT));
    expect(history.nextUndo).toBeNull();
  });

  it('bends round what stands in the way, and held straight marks it red from its first refused node', async () => {
    const { model, history, pick, seen } = await armedTool(palisade());
    pick.hovering?.(FREE_NODE, false);
    pick.dragging?.(FREE_NODE, 0);
    // The tree on node (2, 0) and the building on node (4, 0) stand in the row: the run goes round them.
    const end = { col: 5, row: 0 };
    pick.hovering?.(end, false);
    const around = seen.sowing.at(-1) ?? [];
    expect(around.every(({ refused }) => !refused)).toBe(true);
    expect(around.at(-1)).toMatchObject({ hx: end.col, hy: end.row });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
    expect(seen.sowing.at(-1)?.map(({ refused }) => refused)).toEqual([false, false, true, true, true, true]);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([
      'zajęte: Drzewo 1',
      'stawia: 2 × Palisada',
    ]);
    pick.picked(FREE_NODE, 0, CLICK);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
    const { lanes } = model.main.terrain;
    expect([lanes.objectType[0], lanes.objectType[1]]).not.toContain(NO_OBJECT);
    expect([lanes.objectType[3], history.nextUndo?.name.params]).toEqual([
      NO_OBJECT,
      { kind: 'Palisada', count: 2 },
    ]);
    expect(seen.toasts.at(-1)).toBe('Postawiono 2 z 6 pali: zajęte: Drzewo 1.');
  });

  it('stands over ground cover, taking it off in the same undo step, which undo puts back', async () => {
    const { model, history, pick } = await armedTool(palisade());
    const { lanes, names } = model.main.terrain;
    const nameAt = (node: number) => names.objects[lanes.objectType[node] ?? NO_OBJECT];
    pick.hovering?.(COVER_NODE, false);
    pick.dragging?.(COVER_NODE, 0);
    pick.hovering?.({ col: 5, row: 1 }, false);
    pick.picked(COVER_NODE, 0, CLICK);
    const laid = [9, 10, 11];
    expect(laid.map((node) => [nameAt(node), lanes.objectLevel[node], lanes.objectOwner[node]])).toEqual(
      laid.map(() => ['wall 01', 100, 1]),
    );
    expect(history.nextUndo?.name.params).toEqual({ kind: 'Palisada', count: 3 });
    history.undo();
    expect([nameAt(9), lanes.objectLevel[9], lanes.objectType[10]]).toEqual([COVER, 1, NO_OBJECT]);
    // A click places one post over it as well.
    pick.dragging?.(COVER_NODE, 0);
    pick.picked(COVER_NODE, 0, CLICK);
    expect(nameAt(9)).toBe('wall 01');
  });

  it('places one post on a click, and none on the owner’s own wall, saying why', async () => {
    const { model, history, pick, seen } = await armedTool(palisade());
    pick.hovering?.(FREE_NODE, false);
    pick.dragging?.(FREE_NODE, 0);
    pick.picked(FREE_NODE, 0, CLICK);
    expect(model.main.terrain.lanes.objectType[0]).not.toBe(NO_OBJECT);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.place', params: { kind: 'Palisada' } });
    const wall = { col: 2, row: 3 };
    pick.hovering?.(wall, false);
    pick.dragging?.(wall, 0);
    pick.picked(wall, 0, CLICK);
    expect([history.nextUndo?.name.key, seen.toasts.at(-1)]).toEqual([
      'objects.steps.place',
      'Nic tu nie stanęło: zajęte: wall 01.',
    ]);
  });

  it('takes the run back on Esc and keeps the tool, and lays nothing on the release', async () => {
    const { history, pick, seen } = await armedTool(palisade());
    pick.hovering?.(FREE_NODE, false);
    pick.dragging?.(FREE_NODE, 0);
    pick.hovering?.({ col: 1, row: 0 }, false);
    expect(seen.keys).toEqual(['prowadzi ciąg prosto', 'przerywa pociągnięcie']);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(seen.sowing.at(-1)).toBeNull();
    pick.picked(FREE_NODE, 0, CLICK);
    expect([history.nextUndo, seen.putDowns]).toEqual([null, 0]);
    expect(seen.keys).toContain('przeciągnięty stawia cały ciąg');
  });
});
