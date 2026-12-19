// @vitest-environment jsdom

import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { IN_SET, type MapModel, NO_OBJECT, openMapModel, scopeOf } from '@open-northland/editor/model';
import {
  departmentOf,
  type LandscapeGroupRow,
  type LandscapeKind,
  landscapeKinds,
  listedLevels,
  MOST_SELECTED,
  OBJECT_SECTIONS,
  ownAssortments,
  packAssortments,
} from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import {
  CATAPULT_TRACK,
  FIGHT_TRACK,
  groundTable,
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
} from '@open-northland/map-format';
import { halfCellToScreen } from '@open-northland/render';
import type { Tile } from '@open-northland/world-view/picking';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OBJECT_TYPES, openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { JOB_OF } from '../../../../editor/test/fixtures/people.js';
import { openGround, uniformGround } from '../../../../editor/test/support/ground.js';
import { CLICK_TOLERANCE_PX } from '../../../src/controls/pointer-buttons.js';
import { BRUSH_KEYS } from '../../../src/controls/tool-card/brush-rows.js';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import type { NodeRange } from '../../../src/layers/range.js';
import { CLIPBOARD_LETTERS } from '../../../src/shell/keys.js';
import type { MapPick } from '../../../src/shell/map/armed.js';
import type { MapPlace } from '../../../src/shell/map/show-on-map.js';
import { assortmentEntries } from '../../../src/stages/objects/catalogue/assortments.js';
import type { CatalogueEntry, LandscapeEntry } from '../../../src/stages/objects/catalogue/entries.js';
import { OPTION_KEYS } from '../../../src/stages/objects/options/options.js';
import { createObjectClipboard, type ObjectClipboard } from '../../../src/stages/objects/select/clipboard.js';
import { createObjectsStage, REPLACE_KEY } from '../../../src/stages/objects/stage.js';
import { MODE_KEY } from '../../../src/stages/objects/tools/mode-strip.js';
import type { PlayerChoices } from '../../../src/units/choices.js';
import { stubClothing } from '../../support/clothing.js';
import { CHOICES, HQ, MONSTER, WORLD } from '../../support/players-stage.js';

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
const TREES = landscapeKinds({
  goods: [],
  landscape: [{ typeId: 4, id: 'tree', maxValency: 3, allowedOnEverything: true }],
  landscapeGfx: [
    { editName: 'beech 01', logicType: 4, maxValency: 3, frames: [0, 1, 2] },
    { editName: 'beech 02', logicType: 4, maxValency: 3, frames: [0, 1, 2] },
  ],
});
/** The tribe types of the fixture's peoples. */
const VIKING_TYPE = 1;
const FRANK_TYPE = 2;
const TREE = TREES.get('beech 01');
const SECOND_TREE = TREES.get('beech 02');
/** The palisade's logic type, which no other kind of the catalogue takes. */
const PALISADE_TYPE = 9;
/** A palisade of „Palisady”, a wall a player may own. */
const PALISADE = landscapeKinds({
  goods: [],
  landscape: [
    {
      typeId: PALISADE_TYPE,
      id: 'palisade',
      maxValency: 1,
      allowedOnEverything: true,
      playerIdAllowed: true,
    },
  ],
  landscapeGfx: [{ editName: 'palisade 01', logicType: PALISADE_TYPE, maxValency: 1, frames: [0] }],
}).get('palisade 01');
/** The fixture's stone, which a catalogue may hold as a pile the game draws as another good. */
const FISH_PILE = landscapeKinds({
  goods: [],
  landscape: [{ typeId: PALISADE_TYPE + 1, id: 'fish', maxValency: 5, allowedOnEverything: true }],
  landscapeGfx: [{ editName: 'stone 01', logicType: PALISADE_TYPE + 1, maxValency: 5, frames: [0] }],
}).get('stone 01');
/** The fixture's node 0 holds nothing. */
const FREE_NODE = { col: 0, row: 0 };
/** The names of the pointer, „Postaw” and „Gumka” on the stage's tool tiles. */
const POINTER_TOOL = 'Wskaźnik';
const PLACE_TOOL = 'Postaw';
const ERASE_TOOL = 'Gumka';
/** A drag of the pointer just past a click's tolerance, in px. */
const RIGHT_DRAG_PX = CLICK_TOLERANCE_PX + 1;
/** The tool tile of `root` named `name`. */
function toolTile(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('.editor-objects__tool')].find(
    (tile) => tile.textContent?.includes(name) === true,
  );
}
/** A meadow wide enough for a stroke's stamps to sow before it ends, and a stroke's seed. */
const MEADOW_SIZE = 12;
/** A meadow of 230 x 230 cells, whose every node holds a tree: more than a selection holds. */
const CROWDED_SIZE = 230;
/** Longer than the pointer rests on a node before a drop there is planned. */
const REST_MS = 200;
const FAR_NODE = 20;
const STROKE_SEED = 7;
/** The fixture's node (4, 0), the vertex of a cell whose triangles and those round it are water. */
const WATER_NODE = { col: 4, row: 0 };
/** A row of the pack's lists as the content holds it. */
const row = (name: string, items: readonly [string, number, number][]): LandscapeGroupRow => ({
  name,
  items: items.map(([graphic, level, weight]) => ({ graphic, level, weight })),
});
/** The pack's set of the fixture's two beeches, the first listed young, „Buki” in the author's words. */
const BEECH_ROWS: readonly LandscapeGroupRow[] = [
  row('Beeches', [
    ['beech 01', 1, 1],
    ['beech 02', 3, 1],
  ]),
];

/** jsdom lays nothing out, so it has no scrolling into view. */
const scrollIntoView = Element.prototype.scrollIntoView;

/** jsdom has no popovers, which the find list opens as, no modal dialogs, which a question opens, and
 *  no layout or fonts, which the chips of the catalogue's tree are laid by. */
const popoverProto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
const dialogProto = HTMLDialogElement.prototype as Partial<Pick<HTMLDialogElement, 'showModal' | 'close'>>;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  popoverProto.showPopover = () => {};
  popoverProto.hidePopover = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
});
afterEach(() => {
  vi.restoreAllMocks();
  Element.prototype.scrollIntoView = scrollIntoView;
  delete popoverProto.showPopover;
  delete popoverProto.hidePopover;
  delete dialogProto.showModal;
  delete dialogProto.close;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function openedStage(
  model = openMapModel(openedFixture().map),
  openSeat: (seat: number) => void = () => {},
  clipboard: ObjectClipboard = createObjectClipboard(),
  subMap: typeof SUB_MAP | null = null,
  choices: PlayerChoices = CHOICES,
  /** Kinds the catalogue lists before the fixture's own. */
  leading: readonly CatalogueEntry[] = [],
  /** The rows of the pack's lists, whose sets of the catalogue's graphics „Postaw” offers. */
  rows: readonly LandscapeGroupRow[] = BEECH_ROWS,
) {
  if (TREE === undefined || SECOND_TREE === undefined || PALISADE === undefined)
    throw new Error('no tree or palisade kind');
  const history = createHistory();
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const seen = {
    pick: null as MapPick | null,
    released: false,
    revealed: [] as NodeRange[],
    mouse: [] as (string | null)[],
    /** How many key hints follow the left button's, by each setting of the mouse line. */
    mouseKeys: [] as number[],
    erasing: [] as (number[] | null)[],
    toasts: [] as string[],
    found: [] as ({ hx: number; hy: number } | null)[],
    selected: [] as (number[] | null)[],
    rectangles: 0,
    opened: [] as string[],
    shoals: [] as (number | null)[],
    centred: [] as { hx: number; hy: number }[],
    placesShown: [] as MapPlace[],
    sowing: [] as (number | null)[],
    sown: [] as number[],
    links: [] as (number | null)[],
    ghosts: [] as (string | null)[],
    tools: [] as (string | null)[],
    prepared: [] as number[],
    /** The node of the landscape object the map draws under every client point; null for none. */
    drawn: null as Tile | null,
  };
  const catalogue: readonly CatalogueEntry[] = [
    ...leading,
    {
      thing: 'landscape',
      kind: TREE,
      label: 'Buk 1',
      gameName: null,
      level: { kind: 'growth' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: null,
      search: { name: ['buk', '1'], graphic: ['beech', '01'], place: [] },
    },
    {
      thing: 'landscape',
      kind: SECOND_TREE,
      label: 'Buk 2',
      gameName: null,
      level: { kind: 'growth' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: null,
      search: { name: ['buk', '2'], graphic: ['beech', '02'], place: [] },
    },
    {
      thing: 'landscape',
      kind: PALISADE,
      label: 'Palisada',
      gameName: 'Palisada',
      level: { kind: 'fixed' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: 'built',
      search: { name: ['palisada'], graphic: ['palisade', '01'], place: [] },
    },
    { thing: 'shoal', label: 'Ławica ryb', search: { name: ['ławica'], graphic: [], place: [] } },
    {
      thing: 'herd',
      species: 'deer',
      label: 'Jeleń',
      livestock: false,
      search: { name: ['jeleń'], graphic: [], place: [] },
    },
  ];
  const byName = new Map(
    catalogue.flatMap((entry): [string, LandscapeEntry][] =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry]] : [],
    ),
  );
  const words = await loadEditorMessages('pol');
  const kinds = new Map<string, LandscapeKind>([...byName].map(([name, entry]) => [name, entry.kind]));
  const ours = ownAssortments(kinds);
  const sets = [...ours, ...packAssortments(rows, kinds, ours)];
  const stage = createObjectsStage({
    words,
    clothing: stubClothing(),
    model,
    scope: scopeOf(model, subMap),
    history,
    content: {
      catalogue,
      sets: assortmentEntries(sets, byName, words.objects, (species) => species, 'pl'),
      listedLevels: listedLevels(rows, kinds),
      grounds: GROUNDS,
      measure: () => undefined,
      sprite: async () => null,
      chestReward: () => null,
      graphicLabel: () => null,
      graphicName: () => null,
      graphicCells: () => [],
      landscapeReach: 1,
      speciesLabel: (species) => species,
      animalPicture: () => false,
      fishPicture: () => {},
      vehicleName: () => null,
      vehicles: [],
      signpost: 'Drogowskaz',
      ownedPicture: () => false,
      housePicture: () => false,
      tribeTypes: new Map([
        ['viking', VIKING_TYPE],
        ['frank', FRANK_TYPE],
      ]),
      nationEmblem: () => null,
      linePosts: new Set(),
      wallCover: new Set(),
    },
    choices,
    map: {
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      worldAt: (x, y) => halfCellToScreen(x, y),
      lift: { maxLift: 0, liftAtNode: () => 0 },
      // As the map does, arming ends the pick armed before it.
      arm: (pick) => {
        if (seen.pick !== null && !seen.released) seen.pick.cancelled();
        seen.pick = pick;
        seen.released = false;
      },
      release: () => {
        seen.released = true;
      },
      setMouse: (mouse) => {
        seen.mouse.push(mouse?.left ?? null);
        seen.mouseKeys.push(mouse?.keys.length ?? 0);
      },
      tool: (name) => seen.tools.push(name),
      reveal: (box) => seen.revealed.push(box),
      shownNodes: () => ({ x0: 0, x1: 99, y0: 0, y1: 99 }),
      ghost: (view) => seen.ghosts.push(view === null ? null : (view.refusal ?? view.note)),
      signposts: { hold: () => null, listen: () => () => {} },
      buildingAt: () => null,
      buildingOn: () => null,
      unitAt: () => null,
      unitOfEntity: () => null,
      units: { hover: () => {}, hold: () => {} },
      world: () => WORLD,
      objectAt: () => seen.drawn,
      walkable: () => true,
      ownerColour: () => 0,
      spaceGrabs: () => false,
      armed: () => seen.pick !== null && !seen.released,
      outline: () => {},
      marks: {
        erasing: (nodes) => seen.erasing.push(nodes === null ? null : [...nodes]),
        found: (at) => seen.found.push(at),
        selected: (nodes) =>
          seen.selected.push(nodes === null ? null : [...nodes.keys()].sort((a, b) => a - b)),
        rectangle: () => {
          seen.rectangles++;
        },
        shoals: (list) => seen.shoals.push(list === null ? null : list.length),
        sowing: (things) => seen.sowing.push(things === null ? null : things.length),
        sown: (added) => seen.sown.push(added.length),
        links: (view) => seen.links.push(view === null ? null : view.lines.length),
      },
      centreOn: (hx, hy) => seen.centred.push({ hx, hy }),
      showPlace: (place) => seen.placesShown.push(place),
      scale: () => 1,
      prepareTribe: (tribe) => seen.prepared.push(tribe),
    },
    toast: (text) => seen.toasts.push(text),
    goodIcons: () => {},
    busy: () => false,
    tintPalette: [],
    openSeat,
    placeStart: () => {},
    openPlayers: () => {},
    openGroup: (id) => seen.opened.push(id),
    openRule: (id) => seen.opened.push(id),
    openText: (text) => seen.opened.push(text),
    clipboard,
  });
  document.body.append(stage.element);
  stage.opened();
  return { stage, model, history, canvas, seen };
}

/** The stage open with „Postaw” taken up, which arms the map. */
async function placingStage() {
  const opened = await openedStage();
  toolTile(opened.stage.element, PLACE_TOOL)?.click();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the stage armed nothing');
  return { ...opened, pick };
}

/** The soldier class of the fixture's long sword, the weapon a soldier placed as it holds. */
const SWORDSMAN = 'soldier_sword_long';
const SWORD = 'sword_long';
/** The names the game gives the persons, weapons and goods the tests pick by. */
const ARMED_NAMES: Readonly<Record<string, string>> = {
  [SWORDSMAN]: 'Miecznik',
  soldier_sword_short: 'Krótki miecznik',
  [SWORD]: 'Długi miecz',
  sword_short: 'Krótki miecz',
  smith: 'Kowal',
  baker: 'Piekarz',
  collector: 'Zbieracz',
  child_female: 'Dziewczynka',
  child_male: 'Chłopiec',
  armor_chain: 'Kolczuga',
};
/** A soldier who may wear one armour, beside the woman, who holds nothing. */
const ARMED_PEOPLE = [...CHOICES.people, { slug: SWORDSMAN, name: 'Miecznik' }];
/** A trade the people offers that no job of the content plays, which no tile can place. */
const UNPLAYED_TRADE = 'scribe';
const ARMED_CHOICES: PlayerChoices = {
  ...CHOICES,
  people: ARMED_PEOPLE,
  offersOf: (tribe) => {
    const offers = CHOICES.offersOf(tribe);
    return { ...offers, professions: [...offers.professions, UNPLAYED_TRADE] };
  },
  tradesOf: (tribe) => (tribe === MONSTER ? [] : ARMED_PEOPLE),
  name: (kind, slug) => ARMED_NAMES[slug] ?? CHOICES.name(kind, slug),
  // A hero of the Vikings, whom „Ludzie” shows under every people's switch.
  heroesOf: (tribe) => (tribe === 'viking' ? [{ slug: 'hero_sword_bjarni', name: 'Bjarni' }] : []),
  goods: [...CHOICES.goods, { slug: 'armor_chain', name: 'Kolczuga' }],
  equipment: {
    held: (job, slot) =>
      job === SWORDSMAN && slot === 'armor' ? [{ slug: 'armor_chain', name: 'Kolczuga' }] : [],
    holds: (job, good) => job === SWORDSMAN && good === 'armor_chain',
    wearer: (job) => (job === SWORDSMAN ? 'fighter' : 'civilian'),
    classWeapon: () => undefined,
  },
};
/** Free nodes of the fixture the soldiers and the woman are placed on. */
const ARMED_AT = [
  { col: 5, row: 5 },
  { col: 7, row: 7 },
];
const BARE_AT = { col: 11, row: 11 };
const WOMAN_AT = { col: 9, row: 9 };

/** The stage with „Postaw” taken up, offering {@link ARMED_CHOICES}. */
async function armedStage() {
  const opened = await openedStage(undefined, undefined, undefined, null, ARMED_CHOICES);
  toolTile(opened.stage.element, PLACE_TOOL)?.click();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the stage armed nothing');
  return { ...opened, pick };
}
/** Pick the choice labelled `label` of the dropdown `key` within `root`. */
function pickIn(root: HTMLElement | null, key: string, label: string): void {
  const option = [
    ...(root?.querySelectorAll<HTMLElement>(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`) ?? []),
  ].find((node) => node.textContent?.startsWith(label));
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  option.click();
}

/** The labels of the catalogue's tiles shown. */
const shownTiles = (stage: HTMLElement): (string | null)[] =>
  [
    ...stage.querySelectorAll(
      '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) .editor-objects__tile .editor-objects__label',
    ),
  ].map((label) => label.textContent);
/** Choose the tile of „Ludzie” labelled `tile` and its list `key`'s entry `label`, the soldier's weapon
 *  under „Broń”. */
function choosePerson(stage: HTMLElement, tile: string, label: string, key = 'unit.weapon'): void {
  chooseTile(stage, tile);
  pickIn(stage.querySelector('.editor-objects__kit'), key, label);
}
/** Choose the catalogue's tile labelled `label`, „Postaw” taken up first. */
function chooseTile(stage: HTMLElement, label: string): void {
  toolTile(stage, PLACE_TOOL)?.click();
  [
    ...stage.querySelectorAll<HTMLButtonElement>(
      '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) .editor-objects__tile',
    ),
  ]
    .find((tile) => tile.querySelector('.editor-objects__label')?.textContent === label)
    ?.click();
}
/** The chips of the catalogue's tree: everything and the departments, and the sections of the one open. */
const TREE_CHIPS = '.editor-objects__chip, .editor-objects__section';
/** The words of the catalogue's tree, which a chip is found by. */
const TREE_WORDS = (await loadEditorMessages('pol')).objects;
/** Click the shown chip labelled `label`: a department, or a section, its department's chip first where
 *  that is not open. */
function chooseChip(stage: HTMLElement, label: string): void {
  const chip = (text: string) =>
    [...stage.querySelectorAll<HTMLButtonElement>(TREE_CHIPS)].find(
      (one) => one.textContent === text && one.closest('[hidden]') === null,
    );
  const section = OBJECT_SECTIONS.find((id) => TREE_WORDS.sections[id].label === label);
  if (chip(label) === undefined && section !== undefined)
    chip(TREE_WORDS.departments[departmentOf(section)].label)?.click();
  chip(label)?.click();
}
/** The labels of the catalogue's pressed chips: a department, and the section of it chosen. */
const pressedChips = (stage: HTMLElement): (string | null)[] =>
  [
    ...stage.querySelectorAll(
      '.editor-objects__picker:not([hidden]) :is(.editor-objects__chip, .editor-objects__section)[aria-pressed="true"]',
    ),
  ].map((chip) => chip.textContent);
/** Which way „Postaw” places, as its switch shows it pressed. */
const modeShown = (stage: HTMLElement): string | null =>
  stage.querySelector(`[data-key="${MODE_KEY}"] [aria-pressed="true"]`)?.textContent ?? null;
/** The slider of the brush's size, whichever tool's brush shows. */
const brushSizeSlider = (stage: HTMLElement): HTMLInputElement | null =>
  stage.querySelector<HTMLInputElement>(`[data-key="${BRUSH_KEYS.size}"]`);
/** „Zastępuj”, the one switch of both ways of placing: whether it is on, null while it does not show. */
const replacing = (stage: HTMLElement): { readonly on: boolean; readonly control: HTMLElement } | null => {
  const control = stage.querySelector<HTMLElement>(`[data-key="${REPLACE_KEY}"]`);
  return control === null || control.closest('[hidden]') !== null
    ? null
    : { on: control.ariaChecked === 'true', control };
};
/** The chips of „Właściciel” the stage shows, null while it shows none. */
const ownersShown = (stage: HTMLElement): string[] | null => {
  const row = stage.querySelector(`.editor-objects__card [data-key="${OPTION_KEYS.owner}"]`);
  return row === null || row.closest('[hidden]') !== null
    ? null
    : [...row.querySelectorAll('.editor-objects__owner')].map((chip) => chip.textContent ?? '');
};

/** The fixture's node (0, 2) of its six-node rows, which holds nothing. */
const STONE_NODE = 12;

/** Open „Znajdź na mapie” and choose the entry labelled `label`. */
function chooseFound(stage: HTMLElement, label: string): void {
  stage.querySelector<HTMLButtonElement>('.editor-objects__foot .on-res-select-btn')?.click();
  [...stage.querySelectorAll<HTMLButtonElement>('.editor-objects__foot [role="option"]')]
    .find((row) => row.textContent === label)
    ?.click();
}

/** One terrain edit of the main map's objects through `write`. */
function editObjects(model: MapModel, write: (set: (node: number, type: number) => void) => void): void {
  const edit = model.editTerrain(null);
  write((node, type) => edit.set('objectType', node, type));
  edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A press of the left button at node `(col, row)`, which the stage's map reads as the client point. */
const press = (
  canvas: HTMLCanvasElement,
  type: string,
  col: number,
  row: number,
  buttons = 1,
  shiftKey = false,
): void => {
  canvas.dispatchEvent(new MouseEvent(type, { clientX: col, clientY: row, button: 0, buttons, shiftKey }));
};
/** A click of the left button on node `(col, row)`, a drop landing with the click that follows it. */
const click = (canvas: HTMLCanvasElement, col: number, row: number, shiftKey = false): void => {
  press(canvas, 'pointerdown', col, row, 1, shiftKey);
  press(canvas, 'pointerup', col, row, 0, shiftKey);
  press(canvas, 'click', col, row, 0, shiftKey);
};
/** A drag of the left button from one node to another, released there. */
const drag = (
  canvas: HTMLCanvasElement,
  from: { col: number; row: number },
  to: { col: number; row: number },
): void => {
  press(canvas, 'pointerdown', from.col, from.row);
  press(canvas, 'pointermove', to.col, to.row);
  press(canvas, 'pointerup', to.col, to.row, 0);
  press(canvas, 'click', to.col, to.row, 0);
};
const pressEscape = (): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
};
/** The fixture's six nodes a row. */
const NODE_WIDTH = 6;

describe('the Objects stage', () => {
  it('erases the objects a stroke of Gumka crossed, as one undo step, ground left alone', async () => {
    const { stage, model, history, canvas, seen } = await placingStage();
    const eraser = toolTile(stage.element, ERASE_TOOL);
    eraser?.click();
    expect(seen.released).toBe(true);
    const { lanes } = model.main.terrain;
    const ground = [...lanes.groundA];
    // The fixture's tree stands on node 2 of row 0; a one-cell eraser takes its node alone.
    const narrower = brushSizeSlider(stage.element);
    if (narrower === null) throw new Error('no eraser size');
    narrower.value = '1';
    narrower.dispatchEvent(new Event('input'));
    press(canvas, 'pointerdown', 1, 0);
    press(canvas, 'pointermove', 2, 0);
    expect(seen.erasing.at(-1)).toEqual([2]);
    expect(lanes.objectType[2]).toBe(0);
    press(canvas, 'pointerup', 2, 0, 0);
    expect(lanes.objectType[2]).toBe(NO_OBJECT);
    expect([...lanes.groundA]).toEqual(ground);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.erase', params: { count: 1 } });
    expect(seen.erasing.at(-1)).toBeNull();
    history.undo();
    expect(lanes.objectType[2]).toBe(0);
    stage.dispose();
  });

  it('erases with the right button what „Postaw” places singly, a click the object drawn under the pointer', async () => {
    const { stage, model, history, canvas, seen, pick } = await placingStage();
    const { lanes, names } = model.main.terrain;
    const at = EMPTY_AT;
    const node = nodeOf(at);
    const place = (): void => pick.picked(at, 0, { alt: false, clientX: at.col, clientY: at.row });
    place();
    expect(names.objects[lanes.objectType[node] ?? NO_OBJECT]).toBe('beech 01');
    const right = (type: string, buttons: number, clientX = at.col, clientY = at.row) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientX, clientY, button: 2, buttons }));
    // A drag past a click's few px, back to the node it was pressed on.
    right('pointerdown', 2);
    right('contextmenu', 2);
    right('pointermove', 2, at.col + RIGHT_DRAG_PX);
    right('pointermove', 2);
    right('pointerup', 0);
    expect(lanes.objectType[node]).toBe(NO_OBJECT);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.erase', params: { count: 1 } });
    // A click a node above the tree's own, on its crown as the map draws it, takes the tree and keeps
    // the tool.
    place();
    seen.drawn = at;
    const crown = at.row - 1;
    right('pointerdown', 2, at.col, crown);
    right('contextmenu', 2, at.col, crown);
    right('pointerup', 0, at.col, crown);
    expect(lanes.objectType[node]).toBe(NO_OBJECT);
    history.undo();
    expect(names.objects[lanes.objectType[node] ?? NO_OBJECT]).toBe('beech 01');
    expect([seen.released, toolTile(stage.element, PLACE_TOOL)?.getAttribute('aria-pressed')]).toEqual([
      false,
      'true',
    ]);
    stage.dispose();
  });

  it('counts the map by section and finds a section’s objects one by one, in reading order', async () => {
    const { stage, seen } = await openedStage();
    const foot = stage.element.querySelector('.editor-objects__foot');
    // The fixture's tree, stone and wall are kinds the catalogue lacks, so „Inne ozdoby”; one shoal; two
    // people.
    expect(foot?.querySelector('.editor-objects__count')?.textContent).toBe(
      'Na mapie: 1 ławica, 3 inne ozdoby, 2 osoby.',
    );
    chooseFound(stage.element, 'Inne ozdoby');
    expect([seen.centred.at(-1), seen.found.at(-1)]).toEqual([
      { hx: 2, hy: 0 },
      { hx: 2, hy: 0 },
    ]);
    const steps = foot?.querySelectorAll<HTMLButtonElement>('.editor-objects__steps button');
    steps?.[1]?.click();
    expect(seen.centred.at(-1)).toEqual({ hx: 3, hy: 1 });
    expect(foot?.querySelector('.editor-objects__found')?.textContent).toBe('2 z 3');
    stage.left();
    expect(seen.found.at(-1)).toBeNull();
    stage.dispose();
  });

  it('puts „Próbnik” of „Barwa” away with its tool, armed twice over', async () => {
    const { stage, seen } = await openedStage();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    const sampler = stage.element.querySelector<HTMLButtonElement>('.editor-tints__sampler');
    sampler?.click();
    sampler?.click();
    expect(seen.released).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    expect(seen.released).toBe(true);
    stage.dispose();
  });

  it('finds a section’s objects on the map with the armed tool left as it was', async () => {
    const { stage, pick, seen } = await placingStage();
    chooseFound(stage.element, 'Inne ozdoby');
    expect(seen.found.at(-1)).toEqual({ hx: 2, hy: 0 });
    const place = toolTile(stage.element, PLACE_TOOL);
    expect([
      place?.getAttribute('aria-pressed'),
      seen.pick === pick,
      seen.released,
      seen.tools.at(-1),
    ]).toEqual(['true', true, false, 'Postaw']);
    stage.dispose();
  });

  it('offers an owner for a wall a player may own, „niczyje” first, and none for a tree', async () => {
    const { stage } = await openedStage();
    chooseChip(stage.element, 'Palisady');
    chooseTile(stage.element, 'Palisada');
    expect(ownersShown(stage.element)).toEqual(['niczyje', '0', '1']);
    chooseChip(stage.element, 'Rośliny');
    chooseTile(stage.element, 'Buk 1');
    expect(ownersShown(stage.element)).toBeNull();
    stage.dispose();
  });

  it('finds people by trade, and says under the count what a closed player owns, with the way to it', async () => {
    const model = openMapModel(openedFixture().map);
    const opened: number[] = [];
    const { stage, seen } = await openedStage(model, (seat) => opened.push(seat));
    // The fixture's two people are carriers of seats 0 and 1, which the catalogue names by their slug.
    chooseFound(stage.element, 'carrier (nie ma w grze) (2)');
    expect([seen.centred.at(-1), stage.element.querySelector('.editor-objects__found')?.textContent]).toEqual(
      [{ hx: 1, hy: 1 }, '1 z 2'],
    );
    const hidden = () => stage.element.querySelector<HTMLElement>('.editor-objects__hidden');
    expect(hidden()?.hidden).toBe(true);
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        seats: script.seats.map((entry) => (entry.seat === 1 ? { ...entry, control: 'none' } : entry)),
      },
      ['seats'],
    );
    expect(hidden()?.textContent).toBe(
      'Ukryte: 1 obiekt zamkniętego gracza 1. Gra ich nie tworzy. Otwórz etap Gracze',
    );
    hidden()?.querySelector('button')?.click();
    expect(opened).toEqual([1]);
    stage.dispose();
  });

  it('places a person of „Ludzie” for the chosen player, one undo step, and names the unit in the way', async () => {
    const { stage, model, history, seen } = await placingStage();
    const picker = '.editor-objects__picker:not([hidden])';
    chooseChip(stage.element, 'Ludzie');
    [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        `${picker} .editor-objects__group:not([hidden]) .editor-objects__tile`,
      ),
    ]
      .find((tile) => tile.textContent === 'Kobieta')
      ?.click();
    const pick = seen.pick;
    if (pick === null) throw new Error('the stage armed nothing');
    // Without „niczyje”, the first player is chosen.
    const owners = [...stage.element.querySelectorAll('.editor-objects__owner')].map(
      (chip) => chip.textContent,
    );
    expect(owners).toEqual(['0', '1']);
    const units = model.main.script.units.length;
    pick.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units).toHaveLength(units + 1);
    expect(model.main.script.units.at(-1)).toMatchObject({
      kind: 'person',
      seat: 0,
      profession: 'civilian',
      sex: 'female',
      hx: 5,
      hy: 5,
    });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.place', params: { kind: 'Kobieta' } });
    // The fixture's carrier of player 0 stands on node (1, 1): „Zastępuj” would take him off, and off it
    // names him in the way.
    pick.hovering?.({ col: 1, row: 1 }, false);
    expect(seen.ghosts.at(-1)).toBe('zastąpi: carrier (nie ma w grze)');
    replacing(stage.element)?.control.click();
    pick.hovering?.({ col: 1, row: 1 }, false);
    expect(seen.ghosts.at(-1)).toBe('zajęte: carrier (nie ma w grze), gracz 0 (niebieski)');
    pick.picked({ col: 1, row: 1 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units).toHaveLength(units + 1);
    stage.dispose();
  });

  it('places people with the goods chosen for their kind, takes them with Alt + click and equips a selection at once', async () => {
    const { stage, model, history, canvas, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const armour = (at: { col: number; row: number }) =>
      model.main.script.units.find(
        (unit) => unit.hx === at.col && unit.hy === at.row && unit.kind === 'person',
      );
    const PRESS = { alt: false, clientX: 0, clientY: 0 };
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    for (const at of ARMED_AT) pick.picked(at, 1, PRESS);
    // A soldier holds his class's weapon beside the goods chosen.
    expect(ARMED_AT.map((at) => armour(at))).toEqual(
      ARMED_AT.map(() =>
        expect.objectContaining({
          profession: 'soldier',
          equipment: { weapon: SWORD, armor: 'armor_chain' },
        }),
      ),
    );
    // A kind that holds nothing shows no goods to choose and places nobody armed.
    chooseTile(stage.element, 'Kobieta');
    expect(kit()?.querySelector('[data-key^="unit.equipment"]')).toBeNull();
    pick.picked(WOMAN_AT, 1, PRESS);
    expect(armour(WOMAN_AT)).not.toHaveProperty('equipment');
    // Back on the soldier's tile his weapon and goods stand; emptied, Alt + click on an armed one takes
    // them again.
    chooseTile(stage.element, 'Żołnierz');
    pickIn(kit(), 'unit.equipment.armor', 'brak');
    pick.picked(BARE_AT, 1, PRESS);
    expect(armour(BARE_AT)).toMatchObject({ equipment: { weapon: SWORD } });
    const [first] = ARMED_AT;
    if (first === undefined) throw new Error('no node');
    pick.picked(first, 1, { ...PRESS, alt: true });
    expect(kit()?.querySelector('[data-key="unit.equipment.armor"]')?.textContent).toContain('Kolczuga');

    toolTile(stage.element, POINTER_TOOL)?.click();
    const block = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__selected .editor-objects__properties',
        ),
      ].find((view) => !view.hidden) ?? null;
    const soldiers = [...ARMED_AT, BARE_AT];
    for (const [at, node] of soldiers.entries()) click(canvas, node.col, node.row, at > 0);
    click(canvas, WOMAN_AT.col, WOMAN_AT.row, true);
    // The woman holds no armour, so the block names the slot she lacks.
    expect(block()?.querySelector('[data-key="unit.equipment.armor"]')).toBeNull();
    expect(block()?.textContent).toContain('Zbroja: nie każdy z zaznaczonych może to nosić.');
    click(canvas, WOMAN_AT.col, WOMAN_AT.row, true);
    expect(block()?.querySelector('[data-key="unit.equipment.armor"]')?.textContent).toContain('różne');
    pickIn(block(), 'unit.equipment.armor', 'Kolczuga');
    expect(soldiers.map((at) => armour(at))).toEqual(
      soldiers.map(() => expect.objectContaining({ equipment: { weapon: SWORD, armor: 'armor_chain' } })),
    );
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.equipment', params: { count: 3 } });
    history.undo();
    expect(armour(BARE_AT)).toMatchObject({ equipment: { weapon: SWORD } });
    stage.dispose();
  });

  it('places a boss with his own hit points, size and orders, and sets them on a selection in one step', async () => {
    const { stage, model, history, canvas, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const personAt = (at: { col: number; row: number }) =>
      model.main.script.units.find(
        (unit): unit is Extract<typeof unit, { kind: 'person' }> =>
          unit.hx === at.col && unit.hy === at.row && unit.kind === 'person',
      );
    const type = (root: HTMLElement | null, key: string, value: string): void => {
      const field = root?.querySelector<HTMLInputElement>(`input[data-key="${key}"]`);
      if (field === null || field === undefined) throw new Error(`no field ${key}`);
      field.value = value;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    };
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    // Empty, each field names the people's own.
    expect(kit()?.querySelector<HTMLInputElement>('input[data-key="unit.hitpoints"]')?.placeholder).toBe(
      '5000',
    );
    type(kit(), 'unit.hitpoints', '9999');
    type(kit(), 'unit.scale', '200');
    kit()?.querySelector<HTMLButtonElement>('[data-key="unit.behaviour.ignoresOrders"]')?.click();
    // „Postaw” offers that one behaviour; the others are a placed person's.
    expect(kit()?.querySelectorAll('[data-key^="unit.behaviour."]')).toHaveLength(1);
    const [first, second] = ARMED_AT;
    if (first === undefined || second === undefined) throw new Error('no node');
    pick.picked(first, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(personAt(first)).toMatchObject({
      hitpoints: 9999,
      scalePct: 200,
      behavior: ['uncontrollable'],
    });
    // Past its bounds a field refuses and keeps what it held.
    type(kit(), 'unit.scale', '300');
    expect(kit()?.textContent).toContain('Od 50 do 200 procent.');
    pick.picked(second, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(personAt(second)).toMatchObject({ scalePct: 200 });

    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, first.col, first.row);
    click(canvas, second.col, second.row, true);
    const block = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__selected .editor-objects__properties',
        ),
      ].find((view) => !view.hidden) ?? null;
    type(block(), 'unit.hitpoints', '300');
    expect([personAt(first)?.hitpoints, personAt(second)?.hitpoints]).toEqual([300, 300]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.hitpoints', params: { count: 2 } });
    history.undo();
    expect([personAt(first)?.hitpoints, personAt(second)?.hitpoints]).toEqual([9999, 9999]);
    // Emptied, the field gives them their people's again.
    type(block(), 'unit.scale', '');
    expect([personAt(first), personAt(second)].map((person) => person?.scalePct)).toEqual([
      undefined,
      undefined,
    ]);
    // A behaviour's switch gives its trait to both and keeps the traits they have.
    block()?.querySelector<HTMLButtonElement>('[data-key="unit.behaviour.ghost"]')?.click();
    expect([personAt(first), personAt(second)].map((person) => person?.behavior)).toEqual([
      ['uncontrollable', 'ghost'],
      ['uncontrollable', 'ghost'],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.behaviour', params: { count: 2 } });
    stage.dispose();
  });

  it('lays an armed squad in ranks with one drag, every body marked first, as one undo step', async () => {
    const { stage, model, history, pick, seen } = await armedStage();
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(stage.element.querySelector('.editor-objects__kit'), 'unit.equipment.armor', 'Kolczuga');
    const units = model.main.script.units.length;
    // The fixture's carrier stands on node (1, 1), which the squad skips.
    const from = { col: 1, row: 1 };
    const to = { col: 4, row: 5 };
    pick.dragging?.(from, 0);
    pick.hovering?.(to, false);
    expect(seen.ghosts.at(-1)).toBe('11 × Miecznik');
    pick.picked(from, 0, { alt: false, clientX: 0, clientY: 0 });
    const laid = model.main.script.units.slice(units);
    expect(laid).toHaveLength(11);
    expect(laid.every((unit) => unit.kind === 'person' && unit.equipment?.armor === 'armor_chain')).toBe(
      true,
    );
    expect(new Set(laid.map((unit) => unit.hy))).toEqual(new Set([1, 3, 5]));
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.squad',
      params: { kind: 'Miecznik', count: 11 },
    });
    history.undo();
    expect(model.main.script.units).toHaveLength(units);
    stage.dispose();
  });

  it('shows a people’s persons as a few tiles, whose lists pick whom one places, and search finds a trade', async () => {
    const { stage, model, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const placedAt = (at: { col: number; row: number }) =>
      model.main.script.units.find((unit) => unit.hx === at.col && unit.hy === at.row);
    const PRESS = { alt: false, clientX: 0, clientY: 0 };
    const [smithAt, girlAt, boyAt, bakerAt, gathererAt] = [5, 6, 7, 8, 9].map((at) => ({ col: at, row: at }));
    if (smithAt === undefined || girlAt === undefined || boyAt === undefined) throw new Error('no node');
    if (bakerAt === undefined || gathererAt === undefined) throw new Error('no node');
    const nation = (name: string) =>
      stage.element.querySelector<HTMLButtonElement>(`.editor-objects__nation[aria-label="${name}"]`);
    chooseChip(stage.element, 'Budynki');
    nation('Frank')?.click();
    chooseChip(stage.element, 'Ludzie');
    expect(shownTiles(stage.element)).toEqual([
      'Żołnierz',
      'Osadnik',
      'Kobieta',
      'Dziecko',
      'Niemowlę',
      'Bjarni',
    ]);
    // The section arms its people's first tile, not a hero of another people.
    expect(
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"]',
      )?.textContent,
    ).toBe('Żołnierz');
    nation('Wiking')?.click();
    choosePerson(stage.element, 'Osadnik', 'Kowal', 'unit.job');
    // „Zawód” lists what the tile places, never a trade the people offers that no job plays.
    const trades = [
      ...(kit()?.querySelectorAll('[data-key="unit.job"] ~ [role="listbox"] [role="option"]') ?? []),
    ].map((option) => option.textContent);
    expect(trades).toContain('Kowal');
    expect(trades).not.toContainEqual(expect.stringContaining(UNPLAYED_TRADE));
    pick.picked(smithAt, 1, PRESS);
    expect(placedAt(smithAt)).toMatchObject({ kind: 'person', profession: 'smith' });
    // The tile is drawn as the person it places now.
    const settler = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__group:not([hidden]) .editor-objects__tile',
        ),
      ].find((tile) => tile.textContent === 'Osadnik');
    expect(settler()?.getAttribute('data-tip')).toContain('Osadnik: Kowal');
    // „Ostatnie” names the smith, not the settler the tile placed before the list's pick.
    const recent = () =>
      [...stage.element.querySelectorAll('.editor-objects__recent-kind')].map((kind) =>
        kind.getAttribute('aria-label'),
      );
    expect(recent()).toEqual(['Osadnik: Kowal']);
    choosePerson(stage.element, 'Dziecko', 'dziewczynka', 'unit.sex');
    pick.picked(girlAt, 1, PRESS);
    pickIn(kit(), 'unit.sex', 'chłopiec');
    pick.picked(boyAt, 1, PRESS);
    expect([placedAt(girlAt), placedAt(boyAt)]).toEqual([
      expect.objectContaining({ profession: 'civilian', stage: 'child', sex: 'female' }),
      expect.not.objectContaining({ sex: 'female' }),
    ]);
    // A gatherer's list holds him to one good.
    choosePerson(stage.element, 'Osadnik', 'Zbieracz', 'unit.job');
    pickIn(kit(), 'unit.gathers', 'Drewno');
    pick.picked(gathererAt, 1, PRESS);
    expect(placedAt(gathererAt)).toMatchObject({ profession: 'collector', gathers: 'wood' });
    // Search finds a trade by name and shows it by its tile's pick; choosing it sets the tile's list.
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    search.value = 'piekarz';
    search.dispatchEvent(new Event('input'));
    expect(shownTiles(stage.element)).toEqual(['Osadnik: Piekarz']);
    chooseTile(stage.element, 'Osadnik: Piekarz');
    expect(kit()?.querySelector('[data-key="unit.job"]')?.textContent).toContain('Piekarz');
    pick.picked(bakerAt, 1, PRESS);
    expect(placedAt(bakerAt)).toMatchObject({ profession: 'baker' });
    search.value = '';
    search.dispatchEvent(new Event('input'));
    // Alt + click on the smith arms his tile with his trade.
    pick.picked(smithAt, 1, { ...PRESS, alt: true });
    expect([
      kit()?.querySelector('[data-key="unit.job"]')?.textContent,
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"]',
      )?.textContent,
    ]).toEqual([expect.stringContaining('Kowal'), 'Osadnik']);
    stage.dispose();
  });

  it('drops the goods a pick of another weapon may not hold, and says so', async () => {
    const { stage, model, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    pickIn(kit(), 'unit.weapon', 'Krótki miecz');
    expect(kit()?.textContent).toContain('Zdjęto wyposażenie, którego nowy zawód nie nosi.');
    // The long sword's armour went with the pick.
    pickIn(kit(), 'unit.weapon', 'Długi miecz');
    pick.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ equipment: { weapon: SWORD } });
    expect(model.main.script.units.at(-1)).not.toHaveProperty('equipment.armor');
    // A search hit and „Ostatnie” pick another person of the tile as its list does.
    const dropped = 'Zdjęto wyposażenie, którego nowy zawód nie nosi.';
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    search.value = 'krótki miecz';
    search.dispatchEvent(new Event('input'));
    chooseTile(stage.element, 'Żołnierz: Krótki miecz');
    expect(kit()?.textContent).toContain(dropped);
    pick.picked({ col: 7, row: 7 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ equipment: { weapon: 'sword_short' } });
    expect(model.main.script.units.at(-1)).not.toHaveProperty('equipment.armor');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    const recent = (label: string) =>
      [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__recent-kind')]
        .find((kind) => kind.getAttribute('aria-label') === label)
        ?.click();
    recent('Żołnierz: Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    recent('Żołnierz: Krótki miecz');
    expect(kit()?.textContent).toContain(dropped);
    stage.dispose();
  });

  it("places the owner's own people without a tribe and a people the author picks with it, also after the stage opens again", async () => {
    const model = openMapModel(openedFixture().map);
    const seats = model.main.script.seats.map((row) => (row.seat === 1 ? { ...row, tribe: 'frank' } : row));
    model.setDocument(null, 'script', { ...model.main.script, seats }, ['seats']);
    const { stage, seen } = await openedStage(model);
    const owners = () => [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__owner')];
    const nations = () => [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__nation')];
    const shown = () => stage.element.querySelector('.editor-objects__nation-name')?.textContent;
    const placed = () => model.main.script.units.at(-1);
    chooseTile(stage.element, 'Buk 1');
    chooseChip(stage.element, 'Ludzie');
    // The switch stands on the owner's own people, which follows the Frankish player.
    owners()[1]?.click();
    expect(shown()).toBe('Lud gracza: Frank');
    chooseTile(stage.element, 'Kobieta');
    owners()[0]?.click();
    seen.pick?.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(placed()).toMatchObject({ kind: 'person', seat: 0, profession: 'civilian', sex: 'female' });
    expect(placed()).not.toHaveProperty('tribe');
    nations()
      .find((button) => button.getAttribute('aria-label') === 'Frank')
      ?.click();
    seen.pick?.picked({ col: 6, row: 6 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(placed()).toMatchObject({ kind: 'person', seat: 0, tribe: 'frank', sex: 'female' });
    stage.left();
    stage.opened();
    chooseTile(stage.element, 'Kobieta');
    seen.pick?.picked({ col: 7, row: 7 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(placed()).toMatchObject({ kind: 'person', seat: 0, tribe: 'frank' });
    stage.dispose();
  });

  it('offers no closed player as the owner of a unit to place, and places for an open one once the chosen one closes', async () => {
    const { stage, model, seen } = await placingStage();
    const picker = '.editor-objects__picker:not([hidden])';
    chooseChip(stage.element, 'Ludzie');
    [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        `${picker} .editor-objects__group:not([hidden]) .editor-objects__tile`,
      ),
    ]
      .find((tile) => tile.textContent === 'Kobieta')
      ?.click();
    const owners = () => [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__owner')];
    owners()[1]?.click();
    stage.left();
    model.setDocument(
      null,
      'script',
      {
        ...model.main.script,
        seats: model.main.script.seats.map((row) => (row.seat === 1 ? { ...row, control: 'none' } : row)),
      },
      ['seats'],
    );
    stage.opened();
    expect(owners().map((chip) => chip.textContent)).toEqual(['0']);
    seen.pick?.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ kind: 'person', seat: 0, hx: 5, hy: 5 });
    stage.dispose();
  });

  it('selects a unit with „Zaznacz”, edits its owner and its node as one undo step each, and lets it go on Esc', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    // The fixture's carrier of player 0 lives in a house and has fought.
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units.map((unit) =>
            unit.id === 'u1' && unit.kind === 'person'
              ? {
                  ...unit,
                  home: 'u9' as const,
                  experience: [{ track: 'fight', amount: 3 }],
                  behavior: ['imported' as const],
                }
              : unit,
          ),
          { id: 'u9', kind: 'building', hx: 9, hy: 9, seat: 0, houseType: 'hq', set: 'viking' },
        ],
      },
      ['units'],
    );
    const { stage, history, seen, canvas } = await openedStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 1, 1);
    expect(
      ['.editor-objects__title', '.editor-inspector__kind', '.editor-inspector__owner'].map(
        (part) => props()?.querySelector(part)?.textContent,
      ),
    ).toEqual(['carrier (nie ma w grze)', 'człowiek', '0niebieski']);
    expect(seen.selected.at(-1)).toEqual([NODE_WIDTH + 1]);
    expect(props()?.textContent).toContain('W żadnej grupie.');
    // The map's fight experience stands in „Walka”, and its trait no switch offers stays the map's.
    expect(props()?.querySelector<HTMLInputElement>('[data-key="unit.experience.fight.count"]')?.value).toBe(
      '3',
    );
    expect(props()?.querySelector('.editor-objects__kept')?.textContent).toBe('Z mapy: zachowanie');
    const chips = () => [...(props()?.querySelectorAll<HTMLButtonElement>('.editor-objects__owner') ?? [])];
    expect(chips().map((chip) => [chip.textContent, chip.getAttribute('aria-checked')])).toEqual([
      ['0', 'true'],
      ['1', 'false'],
    ]);
    chips()[1]?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u1')?.seat).toBe(1);
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.owner');
    // The author's label is one step to write and one to take off again.
    const label = () => props()?.querySelector<HTMLInputElement>('input[data-key="unit.label"]');
    const type = (text: string): void => {
      const field = label();
      if (field === null || field === undefined) throw new Error('no label field');
      field.value = text;
      field.dispatchEvent(new Event('change'));
    };
    type('  Bjarni  ');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')?.label).toBe('Bjarni');
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.label');
    expect(label()?.value).toBe('Bjarni');
    type('');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).not.toHaveProperty('label');
    const x = props()?.querySelector<HTMLInputElement>('input[data-key="unit.x"]');
    if (x === null || x === undefined) throw new Error('no position field');
    x.value = '3';
    x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ hx: 3, hy: 1, seat: 1 });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.move', params: { count: 1 } });
    // The carrier of player 1 stands on node (4, 2): a move there is refused, naming it.
    const y = props()?.querySelector<HTMLInputElement>('input[data-key="unit.y"]');
    const xNow = props()?.querySelector<HTMLInputElement>('input[data-key="unit.x"]');
    if (xNow === null || xNow === undefined || y === null || y === undefined) throw new Error('no position');
    xNow.value = '4';
    xNow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const y2 = props()?.querySelector<HTMLInputElement>('input[data-key="unit.y"]');
    if (y2 === null || y2 === undefined) throw new Error('no position');
    y2.value = '2';
    y2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(props()?.textContent).toContain(
      'Nie zmieniono: carrier (nie ma w grze) · zajęte: carrier (nie ma w grze), gracz 1 (czerwony).',
    );
    pressEscape();
    expect(props()?.closest('section')?.hidden).toBe(true);
    expect(seen.selected.at(-1)).toBeNull();
    stage.dispose();
  });

  it("says that another owner breaks a vehicle's crew, drops the broken ties in the same step, and offers no closed player", async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const cart = {
      id: 'u8',
      kind: 'vehicle',
      hx: 5,
      hy: 5,
      seat: 0,
      tribe: 'viking',
      vehicleType: 'handcart',
    } as const;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units.map((unit) =>
            unit.id === 'u1' && unit.kind === 'person'
              ? { ...unit, crews: { vehicle: 'u8' as const, inside: true as const } }
              : unit,
          ),
          cart,
        ],
      },
      ['units'],
    );
    const { stage, history, canvas } = await openedStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, 5, 5);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    expect(props()?.querySelector('.editor-objects__crew')?.textContent).toBe(
      'W załodze jest 1 osoba. Gra sadza w wehikule tylko ludzi jego właściciela: po zmianie właściciela osoba innego gracza opuści załogę.',
    );
    const chips = () => [...(props()?.querySelectorAll<HTMLButtonElement>('.editor-objects__owner') ?? [])];
    chips()[1]?.click();
    const crewman = () => model.main.script.units.find((unit) => unit.id === 'u1');
    expect(model.main.script.units.find((unit) => unit.id === 'u8')?.seat).toBe(1);
    expect(crewman()).not.toHaveProperty('crews');
    history.undo();
    expect(crewman()).toHaveProperty('crews', { vehicle: 'u8', inside: true });
    // Player 1 closed: no unit is given to it.
    model.setDocument(
      null,
      'script',
      {
        ...model.main.script,
        seats: model.main.script.seats.map((row) => (row.seat === 1 ? { ...row, control: 'none' } : row)),
      },
      ['seats'],
    );
    expect(chips().map((chip) => chip.textContent)).toEqual(['0']);
    stage.dispose();
  });

  it('finds the hits again for a step, and at once when an edit takes the one shown', async () => {
    const { stage, model, seen } = await openedStage();
    const found = () => stage.element.querySelector('.editor-objects__found')?.textContent;
    const next = () => stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__steps button')[1];
    chooseFound(stage.element, 'Inne ozdoby');
    next()?.click();
    // A stone on node (0, 2), between the hit shown on (3, 1) and the wall on (2, 3).
    const stone = OBJECT_TYPES.indexOf('stone 01');
    editObjects(model, (set) => set(STONE_NODE, stone));
    await nextTask();
    expect([found(), seen.found.at(-1)]).toEqual(['2 z 3', { hx: 3, hy: 1 }]);
    next()?.click();
    expect([found(), seen.centred.at(-1)]).toEqual(['3 z 4', { hx: 0, hy: 2 }]);
    editObjects(model, (set) => set(STONE_NODE, NO_OBJECT));
    await nextTask();
    expect(seen.found.at(-1)).toBeNull();
    next()?.click();
    expect([found(), seen.centred.at(-1)]).toEqual(['3 z 3', { hx: 2, hy: 3 }]);
    stage.dispose();
  });

  it('brings into view a script edit that replaced every one of the most units a script holds', async () => {
    const { stage, model, seen } = await openedStage();
    // Every animal of a herd on one node: the first on (0, 0), the one replacing it on (5, 3).
    const herd = (offset: number, hx: number, hy: number) =>
      Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, at) => ({
        id: `u${offset + at}` as const,
        kind: 'animal' as const,
        hx,
        hy,
        seat: 'wild' as const,
        species: 'deer',
      }));
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, units: herd(1, 0, 0) }, ['units']);
    model.setDocument(null, 'script', { ...script, units: herd(1 + MAX_LONG_LIST_ENTRIES, 5, 3) }, ['units']);
    stage.travelled();
    expect(seen.revealed.at(-1)).toEqual({ x0: 0, x1: 5, y0: 0, y1: 3 });
    stage.dispose();
  });

  it('marks every shoal while the shoal is chosen, and none once another kind is or the stage is left', async () => {
    const { stage, model, seen } = await placingStage();
    chooseChip(stage.element, 'Ławice ryb');
    // The fixture holds one shoal.
    expect(seen.shoals.at(-1)).toBe(1);
    const edit = model.editTerrain(null);
    edit.addFish({ hx: 5, hy: 3, count: 2 });
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    expect(seen.shoals.at(-1)).toBe(2);
    chooseChip(stage.element, 'Rośliny');
    expect(seen.shoals.at(-1)).toBeNull();
    chooseChip(stage.element, 'Ławice ryb');
    stage.left();
    expect(seen.shoals.at(-1)).toBeNull();
    stage.dispose();
  });

  it('takes back the marks of a stroke Esc cancels and erases nothing', async () => {
    const { stage, model, history, canvas, seen } = await openedStage();
    toolTile(stage.element, ERASE_TOOL)?.click();
    press(canvas, 'pointerdown', 2, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    press(canvas, 'pointerup', 2, 0, 0);
    expect([model.main.terrain.lanes.objectType[2], history.nextUndo, seen.erasing.at(-1)]).toEqual([
      0,
      null,
      null,
    ]);
    expect(seen.toasts.at(-1)).toBe('Usuwanie przerwane, nic nie zniknęło.');
    stage.dispose();
  });

  it('brings an undone or redone placement into view', async () => {
    const { stage, history, pick, seen } = await placingStage();
    pick.picked(FREE_NODE, 0, { alt: false, clientX: 0, clientY: 0 });
    history.undo();
    stage.travelled();
    history.redo();
    stage.travelled();
    const node = { x0: FREE_NODE.col, x1: FREE_NODE.col, y0: FREE_NODE.row, y1: FREE_NODE.row };
    expect(seen.revealed).toEqual([node, node]);
    stage.dispose();
  });

  it('keeps the keyboard on its panel after a press on the map, never on the page', async () => {
    const { stage, canvas } = await openedStage();
    (document.activeElement as HTMLElement | null)?.blur();
    canvas.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).toBe(stage.element);
    stage.dispose();
  });

  it('takes up „Zaznacz” when Esc puts „Postaw” down, also as the stage opens again, and says nothing once left', async () => {
    const { stage, pick, seen } = await placingStage();
    pick.cancelled();
    const pressed = () => toolTile(stage.element, POINTER_TOOL)?.getAttribute('aria-pressed');
    expect([pressed(), seen.mouse.at(-1)]).toEqual(['true', 'zaznacza']);
    stage.left();
    expect(seen.mouse.at(-1)).toBeNull();
    stage.opened();
    expect(seen.mouse.at(-1)).toBe('zaznacza');
    stage.dispose();
  });

  it('opens on the pointer over the catalogue, whose kind takes up „Postaw” and whose chips only browse, and folds it under a selection', async () => {
    const { stage, canvas, seen } = await openedStage();
    const pressedTool = () =>
      stage.element.querySelector('.editor-objects__tool[aria-pressed="true"] > span:last-child')
        ?.textContent;
    const catalogueShown = () =>
      stage.element.querySelector('.editor-objects__picker:not([hidden])') !== null;
    const chosenTile = () =>
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"] .editor-objects__label',
      )?.textContent;
    const head = () => stage.element.querySelector<HTMLButtonElement>('.editor-objects__shelf-head');
    expect([pressedTool(), catalogueShown()]).toEqual(['Wskaźnik', true]);
    chooseChip(stage.element, 'Palisady');
    expect([pressedTool(), seen.pick, chosenTile()]).toEqual(['Wskaźnik', null, 'Palisada']);
    chooseChip(stage.element, 'Rośliny');
    [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        '.editor-objects__group:not([hidden]) .editor-objects__tile',
      ),
    ]
      .find((tile) => tile.textContent === 'Buk 2')
      ?.click();
    expect([pressedTool(), seen.tools.at(-1), seen.pick === null]).toEqual(['Postaw', 'Postaw', false]);
    // Esc puts „Postaw” down for the pointer, the catalogue staying with the kind it armed.
    expect(stage.putDown()).toBe(true);
    expect([pressedTool(), catalogueShown(), chosenTile()]).toEqual(['Wskaźnik', true, 'Buk 2']);
    expect(stage.element.querySelector('.editor-objects__catalogue')?.getAttribute('data-armed')).toBe(
      'false',
    );
    click(canvas, TREE_AT.col, TREE_AT.row);
    expect([catalogueShown(), head()?.hidden, head()?.getAttribute('aria-expanded')]).toEqual([
      false,
      false,
      'false',
    ]);
    head()?.click();
    expect([catalogueShown(), head()?.getAttribute('aria-expanded')]).toEqual([true, 'true']);
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(catalogueShown()).toBe(true);
    pressEscape();
    expect([catalogueShown(), head()?.hidden]).toEqual([true, true]);
    stage.dispose();
  });

  it('keeps what an author rarely places under „Techniczne”, after the others in a search', async () => {
    if (TREE === undefined) throw new Error('no tree kind');
    const falling: CatalogueEntry = {
      thing: 'landscape',
      kind: { ...TREE, name: 'beech 01 falling', section: 'markers', part: null },
      label: 'Buk padający',
      gameName: null,
      level: { kind: 'fixed' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: null,
      search: { name: ['buk', 'padający'], graphic: ['beech', 'falling'], place: [] },
    };
    const { stage } = await openedStage(undefined, undefined, undefined, null, CHOICES, [falling]);
    const listed = () =>
      [
        ...stage.element.querySelectorAll(
          '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) :is(.editor-objects__heading, .editor-objects__label)',
        ),
      ].map((node) => node.textContent);
    const chosen = () =>
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"] .editor-objects__label',
      )?.textContent;
    // Listed first, the falling tree stands under „Techniczne” alone; the sets lead the trees.
    chooseChip(stage.element, 'Rośliny');
    expect([listed().slice(listed().indexOf('Drzewa')), chosen()]).toEqual([
      ['Drzewa', 'Buk 1', 'Buk 2'],
      'Buk 1',
    ]);
    chooseChip(stage.element, 'Techniczne');
    expect([listed(), chosen()]).toEqual([['Etapy i znaczniki', 'Buk padający'], 'Buk padający']);
    chooseChip(stage.element, 'Rośliny');
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    search.value = 'buk';
    search.dispatchEvent(new Event('input'));
    expect(listed()).toEqual([
      'Przyroda · Rośliny',
      'Buki',
      'Buk 1',
      'Buk 2',
      'Techniczne · Etapy i znaczniki',
      'Buk padający',
    ]);
    stage.dispose();
  });

  it('searches every department from its first letter, under the departments’ and sections’ names, and narrows the hits by a chip', async () => {
    const { stage } = await openedStage();
    const listed = () =>
      [
        ...stage.element.querySelectorAll(
          '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) :is(.editor-objects__heading, .editor-objects__label)',
        ),
      ].map((node) => node.textContent);
    const pressed = () => pressedChips(stage.element);
    const faded = () =>
      [
        ...stage.element.querySelectorAll(':is(.editor-objects__chip, .editor-objects__section)[data-empty]'),
      ].map((chip) => chip.textContent);
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    const type = (query: string) => {
      search.value = query;
      search.dispatchEvent(new Event('input'));
    };
    chooseChip(stage.element, 'Ludzie');
    type('pa');
    expect([pressed(), listed(), faded()]).toEqual([
      ['Wszystko'],
      ['Gracze · Palisady', 'Palisada'],
      ['Przyroda'],
    ]);
    // Emptied, the search gives back the chip its first letter left.
    type('');
    expect(pressed()).toEqual(['Gracze', 'Ludzie']);
    // A chip narrows the hits to its department or section and keeps the search, which then keeps the
    // chip; a section without a hit fades.
    type('pa');
    chooseChip(stage.element, 'Gracze');
    expect([pressed(), listed(), faded()]).toEqual([
      ['Gracze'],
      ['Gracze · Palisady', 'Palisada'],
      ['Przyroda', 'Ludzie', 'Potwory', 'Drogowskazy'],
    ]);
    chooseChip(stage.element, 'Palisady');
    expect([pressed(), search.value, listed()]).toEqual([
      ['Gracze', 'Palisady'],
      'pa',
      ['Gracze · Palisady', 'Palisada'],
    ]);
    type('pal');
    expect(pressed()).toEqual(['Gracze', 'Palisady']);
    chooseChip(stage.element, 'Wszystko');
    expect(listed()).toContain('Palisada');
    chooseChip(stage.element, 'Palisady');
    type('');
    expect(pressed()).toEqual(['Gracze', 'Palisady']);
    stage.dispose();
  });

  it('loads the art of the people the nation switch moves to', async () => {
    const { stage, seen } = await openedStage();
    chooseChip(stage.element, 'Ludzie');
    stage.element.querySelector<HTMLButtonElement>('.editor-objects__nation[aria-label="Frank"]')?.click();
    expect(seen.prepared.at(-1)).toBe(FRANK_TYPE);
    stage.dispose();
  });

  it('comes back to the tool, the armed kind, the section, the people and the search the author left', async () => {
    const { stage, seen } = await openedStage();
    const catalogue = stage.element.querySelector<HTMLElement>('.editor-objects__catalogue');
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (catalogue === null || search === null) throw new Error('no catalogue or search');
    chooseTile(stage.element, 'Buk 1');
    chooseChip(stage.element, 'Ludzie');
    stage.element.querySelector<HTMLButtonElement>('.editor-objects__nation[aria-label="Frank"]')?.click();
    chooseTile(stage.element, 'Kobieta');
    search.value = 'kob';
    search.dispatchEvent(new Event('input'));
    const shown = () => ({
      tool: stage.element.querySelector('.editor-objects__tool[aria-pressed="true"] > span:last-child')
        ?.textContent,
      armed: seen.pick !== null && !seen.released,
      kind: stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"]',
      )?.textContent,
      nation: stage.element
        .querySelector('.editor-objects__nation[aria-pressed="true"]')
        ?.getAttribute('aria-label'),
      search: search.value,
    });
    const left = shown();
    expect(left).toEqual({
      tool: 'Postaw',
      armed: true,
      kind: 'Kobieta',
      nation: 'Frank',
      search: 'kob',
    });
    stage.left();
    stage.opened();
    expect(shown()).toEqual(left);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    expect(pressedChips(stage.element)).toEqual(['Gracze', 'Ludzie']);
    stage.dispose();
  });

  it('keeps the keyboard on a tile chosen by keyboard', async () => {
    const { stage } = await placingStage();
    const tile = stage.element.querySelector<HTMLButtonElement>(
      '.editor-objects__group:not([hidden]) .editor-objects__tile',
    );
    if (tile === null) throw new Error('no tile');
    tile.focus();
    tile.click();
    expect(document.activeElement).toBe(tile);
    stage.dispose();
  });

  it('takes the kind Alt + click finds while brushing, keeping the brush the author chose', async () => {
    const { stage, canvas, pick, seen } = await placingStage();
    pick.picked(FREE_NODE, 0, { alt: false, clientX: 0, clientY: 0 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    expect(modeShown(stage.element)).toBe('Pędzlem');
    canvas.dispatchEvent(
      new MouseEvent('pointerup', {
        altKey: true,
        button: 0,
        clientX: FREE_NODE.col,
        clientY: FREE_NODE.row,
      }),
    );
    expect([seen.pick !== pick, seen.mouse.at(-1)]).toEqual([false, 'rozsiewa: Buk 1']);
    stage.dispose();
  });

  it('offers no kind the game draws as another good, and says so when Alt + click takes one off the map', async () => {
    if (FISH_PILE === undefined) throw new Error('no fish pile kind');
    const fish: CatalogueEntry = {
      thing: 'landscape',
      kind: FISH_PILE,
      label: 'Ryba',
      gameName: 'Ryba',
      level: { kind: 'pile' },
      size: null,
      bodyCells: 0,
      alike: 'Złoto',
      drawnAs: 'Złoto',
      wall: null,
      search: { name: ['ryba'], graphic: ['stone', '01'], place: [] },
    };
    const { stage, seen } = await openedStage(undefined, undefined, undefined, null, CHOICES, [fish]);
    toolTile(stage.element, PLACE_TOOL)?.click();
    const { pick } = seen;
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null || pick === null) throw new Error('no search or nothing armed');
    search.value = 'ryba';
    search.dispatchEvent(new Event('input'));
    const labels = [
      ...stage.element.querySelectorAll(
        '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) .editor-objects__label',
      ),
    ].map((node) => node.textContent);
    expect(labels).not.toContain('Ryba');
    pick.picked(STONE_AT, 0, { alt: true, clientX: 0, clientY: 0 });
    expect(seen.toasts.at(-1)).toBe(
      'Rodzaju „Ryba” nie ma w katalogu: gra rysuje go obrazkiem towaru „Złoto”, więc nie da się go postawić.',
    );
    stage.dispose();
  });

  it('leaves the mouse line alone when another stage opens while it is not open', async () => {
    const { stage, seen } = await openedStage();
    stage.left();
    const said = seen.mouse.length;
    // The Terrain tab clicked again, or a trail entry to another stage.
    stage.left();
    expect(seen.mouse.length).toBe(said);
    stage.dispose();
  });

  it('opens on the pointer, brushes „Buki” chosen from the sets and sows a stroke as one undo step, each ghost drawn once while it lasts', async () => {
    // Every stroke draws from one seed, so its stamps sow the same things each run.
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, history, canvas, seen } = await openedStage(
      openGround(uniformGround(MEADOW_SIZE, MEADOW_SIZE, 'meadow green', 'meadow 01')).model,
    );
    const pressed = () => toolTile(stage.element, POINTER_TOOL)?.ariaPressed;
    expect([
      stage.element.querySelector('.editor-objects__tool[aria-pressed="true"]')?.textContent,
      seen.tools.at(-1),
    ]).toEqual(['Wskaźnik', null]);
    chooseTile(stage.element, 'Buki');
    // The brush takes the left button itself: the map waits for no click.
    expect([modeShown(stage.element), seen.tools.at(-1), pressed(), seen.released]).toEqual([
      'Pędzlem',
      'Postaw',
      'false',
      true,
    ]);
    stage.hover({ col: 1, row: 1 });
    expect(seen.ghosts.at(-1)).toMatch(/^około \d+ roślin/);
    press(canvas, 'pointerdown', 1, 1);
    // Far enough for the brush to leave the nodes it began on, which are decided as it leaves them.
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    const drawn = seen.sown.reduce((sum, added) => sum + added, 0);
    expect(drawn).toBeGreaterThan(0);
    // Each stamp draws only what it added: the ghosts drawn are as many as the label counts.
    expect(seen.ghosts.at(-1)).toMatch(new RegExp(`^${drawn} roślin`));
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    expect(seen.sowing.at(-1)).toBeNull();
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.scatter',
      params: { set: 'Buki', count: expect.any(Number) },
    });
    const beech = model.main.terrain.names.objects.indexOf('beech 01');
    expect([...model.main.terrain.lanes.objectType]).toContain(beech);
    history.undo();
    expect([...model.main.terrain.lanes.objectType]).not.toContain(beech);
    stage.dispose();
  });

  it('takes back a stroke Esc cancels and sows nothing', async () => {
    const { stage, history, canvas, seen } = await openedStage();
    chooseTile(stage.element, 'Buki');
    press(canvas, 'pointerdown', 1, 1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    press(canvas, 'pointerup', 1, 1, 0);
    expect([history.nextUndo, seen.sowing.at(-1), seen.toasts.at(-1)]).toEqual([
      null,
      null,
      'Rozsiewanie przerwane, nic nie stanęło.',
    ]);
    stage.dispose();
  });

  it('says at the pointer and after the stroke why a click on water sows nothing', async () => {
    const { stage, history, canvas, seen } = await openedStage();
    chooseTile(stage.element, 'Buki');
    const narrower = brushSizeSlider(stage.element);
    if (narrower === null) throw new Error('no brush size');
    narrower.value = '1';
    narrower.dispatchEvent(new Event('input'));
    stage.hover(WATER_NODE);
    expect(seen.ghosts.at(-1)).toBe('Rośliny nie rosną w wodzie');
    press(canvas, 'pointerdown', WATER_NODE.col, WATER_NODE.row);
    press(canvas, 'pointerup', WATER_NODE.col, WATER_NODE.row, 0);
    expect([history.nextUndo, seen.toasts.at(-1)]).toEqual([
      null,
      'Nic tu nie stanęło: Rośliny nie rosną w wodzie.',
    ]);
    stage.dispose();
  });
});

/** A node of the meadow nothing stands on. */
const OPEN_MEADOW = { col: 6, row: 6 };

describe('placing singly and brushing with „Postaw”', () => {
  const meadow = () => openGround(uniformGround(MEADOW_SIZE, MEADOW_SIZE, 'meadow green', 'meadow 01')).model;
  const key = (pressed: string, shiftKey = false): void => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, shiftKey }));
  };
  const variantLine = (stage: HTMLElement) =>
    stage.querySelector<HTMLElement>('.editor-objects__variant:not([hidden])')?.textContent ?? null;

  const tileLabels = (stage: HTMLElement) =>
    [
      ...stage.querySelectorAll(
        '.editor-objects__picker .editor-objects__group:not([hidden]) .editor-objects__tile .editor-objects__label',
      ),
    ].map((label) => label.textContent);
  const headings = (stage: HTMLElement) =>
    [
      ...stage.querySelectorAll(
        '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) .editor-objects__heading',
      ),
    ].map((heading) => heading.textContent);
  /** Enough draws of a set of two things for both to show. */
  const DRAWS = 16;
  /** What the fixture's set of beeches places: each beech full grown, as a growing plant stands. */
  const BEECH_DRAWS = [`beech 01@${TREE?.highest}`, `beech 02@${SECOND_TREE?.highest}`];

  it('lists a part’s sets first under its own heading, then every graphic of the part', async () => {
    const { stage } = await openedStage(meadow());
    chooseChip(stage.element, 'Rośliny');
    expect(headings(stage.element).slice(0, 2)).toEqual(['Drzewa · Zestawy', 'Drzewa']);
    expect(tileLabels(stage.element).slice(0, 3)).toEqual(['Buki', 'Buk 1', 'Buk 2']);
    stage.dispose();
  });

  it('places singly a thing of a set, the one the pointer showed, R drawing another', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, history, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buki');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    key('p');
    const { pick } = seen;
    if (pick === null) throw new Error('single placing armed nothing');
    expect(modeShown(stage.element)).toBe('Pojedynczo');
    pick.hovering?.(OPEN_MEADOW, false);
    const drawn: (string | undefined)[] = [];
    for (let draw = 0; draw < DRAWS; draw++) {
      drawn.push(seen.mouse.at(-1) ?? undefined);
      key('r');
    }
    // Each R shows another item than the one before.
    expect(drawn.filter((shown, at) => at > 0 && shown === drawn[at - 1])).toEqual([]);
    expect([...new Set(drawn)].sort()).toEqual(['stawia: Buk 1', 'stawia: Buk 2']);
    const shown = seen.mouse.at(-1)?.replace('stawia: ', '');
    expect(variantLine(stage.element)).toBe(`Z zestawu wylosowane: ${shown}. Inne: R.`);
    pick.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    const { names, lanes } = model.main.terrain;
    const node = OPEN_MEADOW.row * MEADOW_SIZE * 2 + OPEN_MEADOW.col;
    const placed = names.objects[lanes.objectType[node] ?? NO_OBJECT];
    const level = lanes.objectLevel[node];
    expect([placed, level]).toEqual(
      shown === 'Buk 1' ? ['beech 01', TREE?.highest] : ['beech 02', SECOND_TREE?.highest],
    );
    // The step holds what the draw placed, which a redo puts back.
    history.undo();
    expect(lanes.objectType[node]).toBe(NO_OBJECT);
    history.redo();
    expect([names.objects[lanes.objectType[node] ?? NO_OBJECT], lanes.objectLevel[node]]).toEqual([
      placed,
      level,
    ]);
    stage.dispose();
  });

  it('places a set along a held drag, each copy drawn, as one undo step named after the set', async () => {
    const { stage, model, history, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buki');
    key('p');
    const { pick } = seen;
    if (pick === null) throw new Error('single placing armed nothing');
    const { row } = OPEN_MEADOW;
    pick.hovering?.({ col: 0, row }, false);
    pick.dragging?.({ col: 0, row }, 0);
    pick.hovering?.({ col: MEADOW_SIZE, row }, false);
    pick.picked({ col: MEADOW_SIZE, row }, 0, { alt: false, clientX: MEADOW_SIZE, clientY: row });
    const { names, lanes } = model.main.terrain;
    const placed = [...lanes.objectType].flatMap((type, node) =>
      type === NO_OBJECT ? [] : [`${names.objects[type]}@${lanes.objectLevel[node]}`],
    );
    expect(placed.length).toBeGreaterThan(1);
    expect(placed.filter((each) => !BEECH_DRAWS.includes(each))).toEqual([]);
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.places',
      params: { kind: 'Buki', count: placed.length },
    });
    stage.dispose();
  });

  it('draws a kind’s level at „Losowo”, placing singly along a drag and with the brush', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, canvas, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buk 1');
    [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__card [role="option"]')]
      .find((option) => option.textContent === 'Losowo')
      ?.click();
    const { pick } = seen;
    if (pick === null) throw new Error('single placing armed nothing');
    const { row } = OPEN_MEADOW;
    pick.hovering?.({ col: 0, row }, false);
    pick.dragging?.({ col: 0, row }, 0);
    pick.hovering?.({ col: MEADOW_SIZE, row }, false);
    pick.picked({ col: MEADOW_SIZE, row }, 0, { alt: false, clientX: MEADOW_SIZE, clientY: row });
    const { lanes } = model.main.terrain;
    const levels = () =>
      new Set(
        [...lanes.objectType].flatMap((type, node) => (type === NO_OBJECT ? [] : [lanes.objectLevel[node]])),
      );
    expect(levels().size).toBeGreaterThan(1);
    lanes.objectType.fill(NO_OBJECT);
    key('b');
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    expect(levels().size).toBeGreaterThan(1);
    stage.dispose();
  });

  it('brushes a set: a stroke sows only its things, a growing plant full grown', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, history, canvas } = await openedStage(meadow());
    chooseTile(stage.element, 'Buki');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    const { names, lanes } = model.main.terrain;
    const sown = new Set(
      [...lanes.objectType].flatMap((type, node) =>
        type === NO_OBJECT ? [] : [`${names.objects[type]}@${lanes.objectLevel[node]}`],
      ),
    );
    expect([...sown].sort()).toEqual(BEECH_DRAWS);
    expect(history.nextUndo?.name.key).toBe('objects.steps.scatter');
    stage.dispose();
  });

  it('shows no draw over a node the set refuses, and the node’s own again past it', async () => {
    const { stage, seen } = await openedStage();
    chooseTile(stage.element, 'Buki');
    key('p');
    const { pick } = seen;
    if (pick === null) throw new Error('single placing armed nothing');
    pick.hovering?.(WATER_NODE, false);
    expect(variantLine(stage.element)).toBeNull();
    pick.hovering?.(FREE_NODE, false);
    expect(variantLine(stage.element)).toMatch(/^Z zestawu wylosowane: Buk [12]\. Inne: R\.$/);
    pick.hovering?.(WATER_NODE, false);
    expect(variantLine(stage.element)).toBeNull();
    stage.dispose();
  });

  it('keeps the way the author chose across the catalogue’s choices, a person placed singly meanwhile', async () => {
    const { stage, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buk 1');
    key('b');
    chooseTile(stage.element, 'Buki');
    chooseTile(stage.element, 'Buk 2');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    key('p');
    chooseTile(stage.element, 'Buki');
    expect(modeShown(stage.element)).toBe('Pojedynczo');
    key('b');
    const toasts = seen.toasts.length;
    chooseChip(stage.element, 'Ludzie');
    expect([modeShown(stage.element), seen.toasts.length]).toEqual(['Pojedynczo', toasts]);
    chooseChip(stage.element, 'Rośliny');
    chooseTile(stage.element, 'Buk 1');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    stage.dispose();
  });

  it('narrows the brush of „Buki” with [ a step at a time to its least size, and no further', async () => {
    const { stage } = await openedStage(meadow());
    chooseTile(stage.element, 'Buki');
    const size = brushSizeSlider(stage.element);
    if (size === null) throw new Error('no brush size');
    const start = Number(size.value);
    expect(start).toBeGreaterThan(BRUSH_SIZE.least);
    const steps = (start - BRUSH_SIZE.least) / BRUSH_SIZE.step;
    const narrowed = Array.from({ length: steps }, (_, at) => start - (at + 1) * BRUSH_SIZE.step);
    const shown: number[] = [];
    // One press past the least size.
    for (let press = 0; press <= steps; press++) {
      key('[');
      shown.push(Number(size.value));
    }
    expect(shown).toEqual([...narrowed, BRUSH_SIZE.least]);
    stage.dispose();
  });

  it('places one animal singly, the herd’s size the brush’s alone', async () => {
    const { stage, model, history, seen } = await openedStage(meadow());
    chooseChip(stage.element, 'Zwierzęta');
    chooseTile(stage.element, 'Jeleń');
    key('p');
    const shows = (part: Element | null): boolean => part !== null && part.closest('[hidden]') === null;
    const herdSize = () => shows(stage.element.querySelector(`[data-key="${OPTION_KEYS.herd}"]`));
    /** The line that says a click places one animal and the brush whole herds. */
    const oneAnimal = () =>
      [...stage.element.querySelectorAll('.editor-objects__card .editor-note')].some(
        (note) =>
          note.textContent === 'Kliknięcie stawia jedno zwierzę. Całe stado sieje pędzel.' && shows(note),
      );
    expect([herdSize(), oneAnimal()]).toEqual([false, true]);
    seen.pick?.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    const animals = model.main.script.units.filter((unit) => unit.kind === 'animal');
    expect([animals.length, history.nextUndo?.name]).toEqual([
      1,
      { key: 'objects.steps.place', params: { kind: 'Jeleń' } },
    ]);
    key('b');
    expect([herdSize(), oneAnimal()]).toEqual([true, false]);
    stage.dispose();
  });

  it('steps a kind through the pictures of its family, the catalogue following, and says when it has one', async () => {
    const { stage, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buk 1');
    expect(modeShown(stage.element)).toBe('Pojedynczo');
    key('r');
    const chosen = stage.element.querySelector(
      '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"] .editor-objects__label',
    );
    expect([chosen?.textContent, seen.mouse.at(-1)]).toEqual(['Buk 2', 'stawia: Buk 2']);
    chooseChip(stage.element, 'Ławice ryb');
    key('r');
    expect(seen.toasts.at(-1)).toBe('Ten obiekt ma jeden wariant.');
    stage.dispose();
  });

  it('lays the card of what is armed in one order: whose it is, its properties, how it is placed, where it lands', async () => {
    const { stage } = await openedStage(meadow());
    const card = () => stage.element.querySelector<HTMLElement>('.editor-objects__card');
    const groups = () =>
      [...(card()?.querySelectorAll<HTMLElement>('[data-group]') ?? [])]
        .filter((group) => !group.hidden)
        .map((group) => group.dataset.group);
    const title = () => card()?.querySelector('h3')?.textContent;
    // The pointer arms nothing, so it shows no card.
    expect(card()?.hidden).toBe(true);
    chooseTile(stage.element, 'Buk 1');
    expect([title(), groups()]).toEqual(['Buk 1', ['properties', 'placing', 'where']]);
    // The way of placing stands in the card, over the brush's rows it brings.
    expect(brushSizeSlider(stage.element)?.closest('[hidden]')).not.toBeNull();
    key('b');
    expect(brushSizeSlider(stage.element)?.closest('[hidden]')).toBeNull();
    expect(brushSizeSlider(stage.element)?.closest('[data-group]')).toBe(
      stage.element.querySelector(`[data-key="${MODE_KEY}"]`)?.closest('[data-group]'),
    );
    chooseChip(stage.element, 'Zwierzęta');
    chooseTile(stage.element, 'Jeleń');
    key('p');
    expect([title(), groups()]).toEqual(['Jeleń', ['owner', 'properties', 'placing', 'where']]);
    // Herds sow free ground alone, so the brush has nothing to say of where.
    key('b');
    expect(groups()).toEqual(['owner', 'properties', 'placing']);
    toolTile(stage.element, ERASE_TOOL)?.click();
    expect([title(), groups()]).toEqual(['Gumka', ['properties', 'placing', 'notes']]);
    stage.dispose();
  });

  it('shows one „Zastępuj” for both ways of placing, on for a click and off for the brush until the author changes either, the brush sowing over trees once on', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const model = meadow();
    const edit = model.editTerrain(null);
    const beech = edit.nameIndex('objects', 'beech 01');
    const nodes = model.main.terrain.lanes.objectType.length;
    for (let node = 0; node < nodes; node++) edit.set('objectType', node, beech);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const { stage, history, canvas, seen } = await openedStage(model);
    chooseTile(stage.element, 'Buk 2');
    const hint = () => replacing(stage.element)?.control.parentElement?.textContent;
    expect(stage.element.querySelectorAll(`[data-key="${REPLACE_KEY}"]`)).toHaveLength(1);
    expect([replacing(stage.element)?.on, hint()]).toEqual([true, 'Zastępujwszystko, co przeszkadza']);
    key('b');
    expect([replacing(stage.element)?.on, hint()]).toEqual([false, 'Zastępujtylko obiekty krajobrazu']);
    // Off, a stroke over the wood sows nothing: every node holds a tree.
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    expect(history.nextUndo).toBeNull();
    replacing(stage.element)?.control.click();
    expect(replacing(stage.element)?.on).toBe(true);
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    const { names, lanes } = model.main.terrain;
    const second = [...lanes.objectType].filter((type) => names.objects[type] === 'beech 02').length;
    expect(second).toBeGreaterThan(0);
    expect(history.nextUndo?.name.key).toBe('objects.steps.scatter');
    expect(seen.toasts.at(-1)).toMatch(new RegExp(`^Zastąpiono ${second} obiekt`));
    history.undo();
    expect([...lanes.objectType].every((type) => type === beech)).toBe(true);
    // Single placing kept its own switch.
    key('p');
    expect(replacing(stage.element)?.on).toBe(true);
    stage.dispose();
  });

  it('asks before a tree placed over the last headquarters takes it, cancels to nothing, then places and takes it off as one step', async () => {
    dialogProto.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    dialogProto.close = function (this: HTMLDialogElement) {
      this.open = false;
    };
    const model = meadow();
    const headquarters = {
      id: 'u7',
      kind: 'building',
      seat: 0,
      houseType: HQ,
      set: 'viking',
      ...{ hx: 6, hy: 6 },
    } as const;
    model.setDocument(
      null,
      'script',
      { ...model.main.script, units: [...model.main.script.units, headquarters] },
      ['units'],
    );
    const units = model.main.script.units;
    const { stage, history, seen } = await openedStage(model);
    chooseTile(stage.element, 'Buk 1');
    seen.pick?.hovering?.(OPEN_MEADOW, false);
    expect(seen.ghosts.at(-1)).toMatch(/^zastąpi: /);
    seen.pick?.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    const dialog = document.querySelector('dialog[open]');
    expect(dialog?.textContent).toContain('zostaje bez kwatery głównej');
    // The question offers no way to keep the building and place over it all the same.
    const buttons = [...(dialog?.querySelectorAll('button') ?? [])].map((button) => button.textContent);
    expect(buttons).not.toContain('Tylko te spoza grup');
    const node = OPEN_MEADOW.row * MEADOW_SIZE * 2 + OPEN_MEADOW.col;
    expect([model.main.script.units, model.main.terrain.lanes.objectType[node]]).toEqual([units, NO_OBJECT]);
    const answer = (label: string) =>
      [...(document.querySelectorAll('dialog[open] button') ?? [])]
        .find((button): button is HTMLButtonElement => button.textContent === label)
        ?.click();
    answer('Anuluj');
    expect([model.main.script.units, model.main.terrain.lanes.objectType[node], history.nextUndo]).toEqual([
      units,
      NO_OBJECT,
      null,
    ]);
    seen.pick?.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    answer('Usuń wszystkie');
    const { names, lanes } = model.main.terrain;
    const replaced = () => [
      names.objects[lanes.objectType[node] ?? NO_OBJECT],
      model.main.script.units.includes(headquarters),
    ];
    expect(replaced()).toEqual(['beech 01', false]);
    history.undo();
    expect([model.main.script.units, lanes.objectType[node], history.nextUndo]).toEqual([
      units,
      NO_OBJECT,
      null,
    ]);
    history.redo();
    expect(replaced()).toEqual(['beech 01', false]);
    stage.dispose();
  });

  it('places an animal singly on the sub-map the view shows, the main map left alone', async () => {
    const model = openMapModel(openedFixture().map);
    const { stage, seen } = await openedStage(model, undefined, undefined, SUB_MAP);
    chooseChip(stage.element, 'Zwierzęta');
    chooseTile(stage.element, 'Jeleń');
    key('p');
    const animals = (subMap: typeof SUB_MAP | null) =>
      scopeOf(model, subMap).script.units.filter((unit) => unit.kind === 'animal').length;
    seen.pick?.picked(FREE_NODE, 0, { alt: false, clientX: FREE_NODE.col, clientY: FREE_NODE.row });
    expect([animals(SUB_MAP), animals(null)]).toEqual([1, 0]);
    stage.dispose();
  });

  it('brushes one kind alone with B, and keeps a person to single placing, saying why', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, canvas, seen } = await openedStage(meadow());
    chooseTile(stage.element, 'Buk 2');
    key('b');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    const { names, lanes } = model.main.terrain;
    const sown = new Set(
      [...lanes.objectType].filter((type) => type !== NO_OBJECT).map((type) => names.objects[type]),
    );
    expect([...sown]).toEqual(['beech 02']);
    chooseChip(stage.element, 'Ludzie');
    key('b');
    expect([modeShown(stage.element), seen.toasts.at(-1)]).toEqual([
      'Pojedynczo',
      'Ludzi stawiasz pojedynczo albo całym oddziałem: przeciągnij po mapie.',
    ]);
    stage.dispose();
  });

  it('hands the keyboard to the pointer’s tile when putting „Postaw” down hides the control that held it, and leaves it on the catalogue', async () => {
    const { stage, pick } = await placingStage();
    const pointerTile = toolTile(stage.element, POINTER_TOOL);
    stage.element.querySelector<HTMLButtonElement>(`[data-key="${MODE_KEY}"] button`)?.focus();
    pick.cancelled();
    expect(document.activeElement).toBe(pointerTile);
    toolTile(stage.element, PLACE_TOOL)?.click();
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    search?.focus();
    stage.putDown();
    expect(document.activeElement).toBe(search);
    stage.dispose();
  });

  it('puts an armed tool down for the pointer once, which names no tool', async () => {
    const { stage, seen } = await placingStage();
    expect([stage.putDown(), seen.tools.at(-1), stage.putDown()]).toEqual([true, null, false]);
    toolTile(stage.element, ERASE_TOOL)?.click();
    expect([seen.tools.at(-1), stage.putDown(), seen.tools.at(-1)]).toEqual(['Gumka', true, null]);
    stage.dispose();
  });
});

/** The fixture's tree on node (2, 0), its stone on (3, 1) and an empty node (0, 2). */
const TREE_AT = { col: 2, row: 0 };
const STONE_AT = { col: 3, row: 1 };
const EMPTY_AT = { col: 0, row: 2 };
/** The empty node east of the stone. */
const BESIDE_STONE = { col: 4, row: 1 };
const nodeOf = ({ col, row }: { col: number; row: number }) => row * NODE_WIDTH + col;
/** The stage open with „Zaznacz” taken up. */
async function selectingStage(...args: Parameters<typeof openedStage>) {
  const opened = await openedStage(...args);
  toolTile(opened.stage.element, POINTER_TOOL)?.click();
  return opened;
}
const key = (key: string, modifiers: { ctrlKey?: boolean } = {}): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers }));
};

describe('„Zaznacz” of the Objects stage', () => {
  it('copies a landscape object and pastes it where a click lands, also on another map, one undo step each', async () => {
    const clipboard = createObjectClipboard();
    const { stage, model, history, canvas, seen } = await selectingStage(undefined, undefined, clipboard);
    click(canvas, TREE_AT.col, TREE_AT.row);
    expect(seen.selected.at(-1)).toEqual([nodeOf(TREE_AT)]);
    expect(
      stage.element.querySelector('.editor-objects__properties:not([hidden]) .editor-objects__title')
        ?.textContent,
    ).toBe('tree 01');
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row, 0);
    expect(seen.ghosts.at(-1)).toBe('Kliknij, żeby wkleić');
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const { lanes, names } = model.main.terrain;
    expect(names.objects[lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT]).toBe('tree 01');
    expect(lanes.objectLevel[nodeOf(EMPTY_AT)]).toBe(lanes.objectLevel[nodeOf(TREE_AT)]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.paste', params: { count: 1 } });
    // A paste onto an object is refused, said at the pointer, and changes nothing.
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.paste', params: { count: 1 } });
    history.undo();
    expect(lanes.objectType[nodeOf(EMPTY_AT)]).toBe(NO_OBJECT);
    stage.dispose();
    // The clipboard outlives the map: another map's stage pastes it.
    const other = await selectingStage(openMapModel(openedFixture().map), undefined, clipboard);
    key('v', { ctrlKey: true });
    click(other.canvas, EMPTY_AT.col, EMPTY_AT.row);
    expect(other.model.main.terrain.lanes.objectType[nodeOf(EMPTY_AT)]).not.toBe(NO_OBJECT);
    other.stage.dispose();
  });

  it('selects and pastes on the sub-map the view shows, the main map left alone', async () => {
    const clipboard = createObjectClipboard();
    const first = await selectingStage(undefined, undefined, clipboard);
    click(first.canvas, TREE_AT.col, TREE_AT.row);
    key('c', { ctrlKey: true });
    first.stage.dispose();
    const model = openMapModel(openedFixture().map);
    const { stage, canvas, history, seen } = await selectingStage(model, undefined, clipboard, SUB_MAP);
    key('v', { ctrlKey: true });
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const objectOn = (subMap: typeof SUB_MAP | null) =>
      scopeOf(model, subMap).terrain.lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT;
    expect(objectOn(SUB_MAP)).not.toBe(NO_OBJECT);
    expect(objectOn(null)).toBe(NO_OBJECT);
    expect(seen.selected.at(-1)).toEqual([nodeOf(EMPTY_AT)]);
    history.undo();
    expect(objectOn(SUB_MAP)).toBe(NO_OBJECT);
    stage.dispose();
  });

  it('names the map a copy came from on another map, and says on the ghost which units stay behind there', async () => {
    const clipboard = createObjectClipboard();
    const first = await selectingStage(undefined, undefined, clipboard);
    // The fixture's carrier of player 1 on node (4, 2).
    click(first.canvas, 4, 2);
    key('c', { ctrlKey: true });
    first.stage.dispose();
    const { map } = openedFixture();
    const other = openMapModel({
      ...map,
      meta: { ...map.meta, header: { ...map.meta.header, map: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' } },
      main: {
        ...map.main,
        script: { ...map.main.script, seats: map.main.script.seats.filter((seat) => seat.seat !== 1) },
      },
    });
    const { stage, canvas, seen } = await selectingStage(other, undefined, clipboard);
    expect(
      stage.element.querySelector('.editor-objects__select > .editor-note:last-child')?.textContent,
    ).toBe('W schowku: 1 obiekt z mapy „Dolina”.');
    key('v', { ctrlKey: true });
    press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row, 0);
    expect(seen.ghosts.at(-1)).toBe('Kliknij, żeby wkleić. Bez 1 jednostki gracza, którego tu nie ma');
    stage.dispose();
  });

  it('moves the selection by a drag as one undo step, and refuses a drop onto another object', async () => {
    const { stage, model, history, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    // While the drag lasts the mouse line offers no click.
    press(canvas, 'pointerdown', TREE_AT.col, TREE_AT.row);
    press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row);
    expect([seen.mouse.at(-1), seen.mouseKeys.at(-1)]).toEqual(['przenosi zaznaczone', 0]);
    press(canvas, 'pointerup', EMPTY_AT.col, EMPTY_AT.row, 0);
    press(canvas, 'click', EMPTY_AT.col, EMPTY_AT.row, 0);
    const { lanes } = model.main.terrain;
    expect([lanes.objectType[nodeOf(TREE_AT)], lanes.objectType[nodeOf(EMPTY_AT)]]).toEqual([NO_OBJECT, 0]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.move', params: { count: 1 } });
    // The selection followed its tree.
    expect(seen.selected.at(-1)).toEqual([nodeOf(EMPTY_AT)]);
    drag(canvas, EMPTY_AT, STONE_AT);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    expect(lanes.objectType[nodeOf(EMPTY_AT)]).toBe(0);
    history.undo();
    expect(lanes.objectType[nodeOf(TREE_AT)]).toBe(0);
    stage.dispose();
  });

  it('takes with a rectangle what „Zaznaczaj” names, adds with Shift and sums several up', async () => {
    const { stage, canvas, seen } = await selectingStage();
    const title = () =>
      stage.element.querySelector('.editor-objects__properties:not([hidden]) .editor-objects__title');
    drag(canvas, { col: 0, row: 0 }, { col: 5, row: 3 });
    // The tree, the stone, the wall, the shoal and both carriers.
    expect(title()?.textContent).toBe('Zaznaczono 6 obiektów');
    // The inspector takes the room of „Zaznaczaj” and of the foot; both come back with the selection gone.
    const filterRow = () =>
      stage.element.querySelector<HTMLElement>('.editor-objects__select > .editor-objects__field');
    expect([filterRow()?.hidden, stage.element.hasAttribute('data-selecting')]).toEqual([true, true]);
    pressEscape();
    expect([filterRow()?.hidden, stage.element.hasAttribute('data-selecting')]).toEqual([false, false]);
    stage.element.querySelector<HTMLButtonElement>('.editor-objects__select .on-res-select-btn')?.click();
    [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__select [role="option"]')]
      .find((each) => each.textContent === 'Ławice ryb')
      ?.click();
    drag(canvas, { col: 0, row: 0 }, { col: 5, row: 3 });
    expect(title()?.textContent).toBe('Ławica ryb');
    click(canvas, TREE_AT.col, TREE_AT.row, true);
    expect(title()?.textContent).toBe('Zaznaczono 2 obiekty');
    expect(seen.rectangles).toBeGreaterThan(0);
    stage.dispose();
  });

  it('says why a paste or a drop refuses a spot once the pointer rests there, before the click', async () => {
    const { stage, canvas, seen } = await selectingStage();
    vi.useFakeTimers();
    try {
      click(canvas, TREE_AT.col, TREE_AT.row);
      press(canvas, 'pointerdown', TREE_AT.col, TREE_AT.row);
      press(canvas, 'pointermove', STONE_AT.col, STONE_AT.row);
      expect(seen.ghosts.at(-1)).toBe('Puść, żeby przenieść');
      vi.advanceTimersByTime(REST_MS);
      expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
      press(canvas, 'pointerup', STONE_AT.col, STONE_AT.row, 0);
      press(canvas, 'click', STONE_AT.col, STONE_AT.row, 0);
      key('c', { ctrlKey: true });
      key('v', { ctrlKey: true });
      press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row, 0);
      press(canvas, 'pointermove', STONE_AT.col, STONE_AT.row, 0);
      vi.advanceTimersByTime(REST_MS);
      expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    } finally {
      vi.useRealTimers();
    }
    stage.dispose();
  });

  it('moves by the drag that drops, never by the plan of an earlier drag that rested on the same node', async () => {
    const { stage, model, canvas } = await selectingStage();
    vi.useFakeTimers();
    try {
      click(canvas, TREE_AT.col, TREE_AT.row);
      click(canvas, STONE_AT.col, STONE_AT.row, true);
      // A drag of the tree rests where it would take the stone off the map, and is taken back.
      press(canvas, 'pointerdown', TREE_AT.col, TREE_AT.row);
      press(canvas, 'pointermove', BESIDE_STONE.col, BESIDE_STONE.row);
      vi.advanceTimersByTime(REST_MS);
      pressEscape();
      press(canvas, 'pointerup', BESIDE_STONE.col, BESIDE_STONE.row, 0);
      // A drag of the stone drops there: both move one node east.
      drag(canvas, STONE_AT, BESIDE_STONE);
    } finally {
      vi.useRealTimers();
    }
    const { lanes, names } = model.main.terrain;
    const nameOn = (at: { col: number; row: number }) =>
      names.objects[lanes.objectType[nodeOf(at)] ?? NO_OBJECT];
    expect([nameOn(BESIDE_STONE), nameOn({ col: TREE_AT.col + 1, row: TREE_AT.row })]).toEqual([
      'stone 01',
      'tree 01',
    ]);
    stage.dispose();
  });

  it('refuses a rectangle that would take more than a selection holds, saying how many it would take', async () => {
    const { model } = openGround(uniformGround(CROWDED_SIZE, CROWDED_SIZE, 'meadow green', 'meadow 01'));
    const nodes = CROWDED_SIZE * HALF_CELLS_PER_CELL * CROWDED_SIZE * HALF_CELLS_PER_CELL;
    const edit = model.editTerrain(null);
    const tree = edit.nameIndex('objects', 'tree 01');
    for (let node = 0; node < nodes; node++) edit.set('objectType', node, tree);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const { stage, canvas, seen } = await selectingStage(model);
    const last = CROWDED_SIZE * HALF_CELLS_PER_CELL - 1;
    drag(canvas, { col: 0, row: 0 }, { col: last, row: last });
    const said = seen.toasts.at(-1) ?? '';
    expect(said).toMatch(/^Zaznaczenie objęłoby .+, a mieści najwyżej .+\.$/);
    // Every tree and the fixture's units.
    expect(said.replace(/\D/g, '')).toBe(`${nodes + model.main.script.units.length}${MOST_SELECTED}`);
    expect(seen.selected.filter((ringed) => ringed !== null)).toEqual([]);
    stage.dispose();
  });

  it('says that one owner for several units breaks a crew only for a tie that leaves the selection', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const cart = {
      id: 'u8',
      kind: 'vehicle',
      hx: 5,
      hy: 5,
      seat: 0,
      tribe: 'viking',
      vehicleType: 'handcart',
    } as const;
    const crewed = script.units.map((unit) =>
      unit.id === 'u1' && unit.kind === 'person'
        ? { ...unit, crews: { vehicle: 'u8' as const, inside: true as const } }
        : unit,
    );
    model.setDocument(null, 'script', { ...script, units: [...crewed, cart] }, ['units']);
    const { stage, canvas } = await selectingStage(model);
    const note = () =>
      [...stage.element.querySelectorAll('.editor-objects__crew')].find(
        (each) => each.closest('[hidden]') === null,
      );
    // The crewman on node (1, 1) with his cart, then with the other carrier on node (4, 2) instead.
    click(canvas, 1, 1);
    click(canvas, cart.hx, cart.hy, true);
    expect(note()).toBeUndefined();
    click(canvas, 4, 2, true);
    click(canvas, cart.hx, cart.hy, true);
    expect(note()?.textContent).toMatch(/^W zaznaczeniu jest załoga wehikułu/);
    stage.dispose();
  });

  it('removes the selection with Delete as one undo step, and lets it go with Esc', async () => {
    const { stage, model, history, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    key('Delete');
    expect(model.main.terrain.lanes.objectType[nodeOf(TREE_AT)]).toBe(NO_OBJECT);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.erase', params: { count: 1 } });
    history.undo();
    click(canvas, TREE_AT.col, TREE_AT.row);
    pressEscape();
    expect(seen.selected.at(-1)).toBeNull();
    stage.dispose();
  });

  it('cuts with Ctrl + X, duplicates with Ctrl + D and takes every object with Ctrl + A from any tool', async () => {
    const clipboard = createObjectClipboard();
    const { stage, model, history, canvas, seen } = await selectingStage(undefined, undefined, clipboard);
    const { lanes, names } = model.main.terrain;
    click(canvas, TREE_AT.col, TREE_AT.row);
    key(CLIPBOARD_LETTERS.cut, { ctrlKey: true });
    expect(lanes.objectType[nodeOf(TREE_AT)]).toBe(NO_OBJECT);
    expect(clipboard.held).not.toBeNull();
    history.undo();
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(stage.framed()).toEqual({
      x0: STONE_AT.col,
      x1: STONE_AT.col,
      y0: STONE_AT.row,
      y1: STONE_AT.row,
    });
    // The browser's own Ctrl + D would bookmark the page.
    const duplicate = new KeyboardEvent('keydown', {
      key: CLIPBOARD_LETTERS.duplicate,
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(duplicate);
    expect([duplicate.defaultPrevented, seen.mouse.at(-1)]).toEqual([true, 'wkleja']);
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    expect(names.objects[lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT]).toBe('stone 01');
    pressEscape();
    toolTile(stage.element, ERASE_TOOL)?.click();
    key(CLIPBOARD_LETTERS.all, { ctrlKey: true });
    expect(seen.tools.at(-1)).toBeNull();
    expect(seen.selected.at(-1)).toEqual(
      expect.arrayContaining([nodeOf(TREE_AT), nodeOf(STONE_AT), nodeOf(EMPTY_AT)]),
    );
    expect(stage.framed()).toMatchObject({ x0: 0, y0: 0 });
    stage.dispose();
  });

  it('hands the keyboard to the panel when the properties it was in go with the selection', async () => {
    const { stage, canvas } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    const x = stage.element.querySelector<HTMLInputElement>('input[data-key="object.x"]');
    x?.focus();
    pressEscape();
    expect(document.activeElement).toBe(stage.element);
    stage.dispose();
  });

  it('takes up „Zaznacz” and its paste with Ctrl + V from another tool, and Esc ends the paste first', async () => {
    const { stage, canvas, seen } = await placingStage();
    const tool = () => toolTile(stage.element, POINTER_TOOL)?.getAttribute('aria-pressed');
    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, TREE_AT.col, TREE_AT.row);
    key('c', { ctrlKey: true });
    toolTile(stage.element, PLACE_TOOL)?.click();
    key('v', { ctrlKey: true });
    expect([tool(), seen.mouse.at(-1)]).toEqual(['true', 'wkleja']);
    pressEscape();
    expect(seen.mouse.at(-1)).toBe('zaznacza');
    expect(seen.selected.at(-1)).toEqual([nodeOf(TREE_AT)]);
    stage.dispose();
  });

  it('links a unit’s group and the rules that use it into Reguły, and gives the keyboard back to the link', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        groups: [{ id: 'gp4', kind: 'people' }],
        units: script.units.map((unit) =>
          unit.id === 'u1' && unit.kind === 'person' ? { ...unit, group: 'gp4' as const } : unit,
        ),
      },
      ['units', 'rules'],
    );
    const { stage, canvas, seen } = await selectingStage(model);
    click(canvas, 1, 1);
    const link = [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-link')].find(
      (each) => each.textContent === 'Grupa 4',
    );
    expect(stage.element.textContent).toContain('Żadna reguła go nie używa.');
    link?.focus();
    link?.click();
    expect(seen.opened).toEqual(['gp4']);
    (document.activeElement as HTMLElement | null)?.blur();
    stage.returned();
    expect(document.activeElement?.textContent).toBe('Grupa 4');
    // A typed position moves the unit as a drag does: the question about its group asks first.
    dialogProto.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    const x = stage.element.querySelector<HTMLInputElement>('input[data-key="unit.x"]');
    if (x === null) throw new Error('no position field');
    x.value = '0';
    x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(document.querySelector('dialog[open]')?.textContent).toContain('Przenieść obiekty z grup?');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ hx: 1, hy: 1 });
    stage.dispose();
  });

  it('names a man of no people and offers him no trade, which would leave his tribe of no people alone', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const units = script.units.map((unit): ScriptDocument['units'][number] => {
      if (unit.id !== 'u1' || unit.kind !== 'person') return unit;
      const { id, kind, hx, hy, seat } = unit;
      return { id, kind, hx, hy, seat, noPeople: true as const };
    });
    model.setDocument(null, 'script', { ...script, units }, ['units']);
    const { stage, canvas } = await openedStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, 1, 1);
    const props = stage.element.querySelector<HTMLElement>('.editor-objects__props');
    expect([
      props?.querySelector('.editor-objects__title')?.textContent,
      props?.querySelector('[data-key="unit.job"]'),
      props?.querySelector('.editor-objects__fixed')?.textContent,
    ]).toEqual(['Człowiek bez ludu', null, 'Człowiek bez ludu']);
    stage.dispose();
  });

  it('changes the level of one object as one undo step, and the properties follow the undo', async () => {
    const { stage, model, history, canvas } = await selectingStage();
    // A beech of the catalogue at its first level on the empty node.
    const edit = model.editTerrain(null);
    edit.set('objectType', nodeOf(EMPTY_AT), edit.nameIndex('objects', 'beech 01'));
    edit.set('objectLevel', nodeOf(EMPTY_AT), 1);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const level = () =>
      stage.element.querySelector<HTMLButtonElement>(
        '.editor-objects__selected .editor-objects__options .on-res-select-btn',
      );
    level()?.click();
    [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__selected .on-res-select-option')]
      .at(-1)
      ?.click();
    expect(model.main.terrain.lanes.objectLevel[nodeOf(EMPTY_AT)]).toBe(TREE?.highest);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.object', params: { kind: 'Buk 1' } });
    history.undo();
    expect(level()?.textContent).toBe('etap 1 z 3');
    stage.dispose();
  });

  it('shows a thing another stage asks for, selected and in view', async () => {
    const { stage, seen } = await openedStage();
    stage.showThing({ kind: 'landscape', node: nodeOf(STONE_AT) });
    expect(seen.selected.at(-1)).toEqual([nodeOf(STONE_AT)]);
    expect(seen.revealed.at(-1)).toEqual({
      x0: STONE_AT.col,
      x1: STONE_AT.col,
      y0: STONE_AT.row,
      y1: STONE_AT.row,
    });
    expect(stage.nameOf({ kind: 'landscape', node: nodeOf(STONE_AT) })).toBe('stone 01');
    stage.dispose();
  });
});

describe('a building’s workers and a person’s home and work', () => {
  /** The fixture with a headquarters of player 0 on node (3, 3), which employs carriers. */
  const withHeadquarters = () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units,
          { id: 'u9', kind: 'building', hx: 3, hy: 3, seat: 0, houseType: 'hq', set: 'viking' },
        ],
      },
      ['units'],
    );
    return model;
  };
  const buttonNamed = (root: HTMLElement | null | undefined, text: string) =>
    [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (each) => each.textContent === text,
    );
  const pickAt = (pick: MapPick | null, col: number, row: number): void => {
    if (pick === null || pick.tool === true) throw new Error('no banner pick armed');
    pick.picked({ col, row }, 0, { alt: false, clientX: col, clientY: row });
  };

  it('assigns a person picked on the map, draws the line, removes him, and refuses another player’s', async () => {
    const model = withHeadquarters();
    const { stage, history, seen, canvas } = await openedStage(model);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 3, 3);
    expect(props()?.textContent).toContain('Pracownicy');
    expect(props()?.textContent).toContain('Nikt tu nie pracuje.');
    buttonNamed(props(), 'Przypisz…')?.click();
    pickAt(seen.pick, 1, 1);
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ work: 'u9' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.link');
    expect(seen.links.at(-1)).toBe(1);
    const row = props()?.querySelector('.editor-objects__linked');
    expect(row?.textContent).toContain('carrier (nie ma w grze)');
    // „Pokaż na mapie” beside the worker moves the view to him and makes no step.
    const worker = model.main.script.units.find((unit) => unit.id === 'u1');
    const step = history.nextUndo;
    row?.querySelector<HTMLButtonElement>('.editor-show-on-map')?.click();
    expect([seen.placesShown.at(-1), history.nextUndo]).toEqual([
      { kind: 'node', hx: worker?.hx, hy: worker?.hy },
      step,
    ]);
    row?.querySelector<HTMLButtonElement>('.editor-objects__link-remove')?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).not.toHaveProperty('work');
    // The carrier on (4, 2) is player 1's: the game would not post him at player 0's headquarters.
    buttonNamed(props(), 'Przypisz…')?.click();
    pickAt(seen.pick, 4, 2);
    expect(model.main.script.units.find((unit) => unit.id === 'u2')).not.toHaveProperty('work');
    expect(props()?.textContent).toContain('Nie zmieniono: budynek należy do innego gracza.');
    stage.dispose();
  });

  it('adds a worker beside the door in one undo step, and edits a person’s workplace from his panel', async () => {
    const model = withHeadquarters();
    const { stage, history, seen, canvas } = await openedStage(model);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 3, 3);
    const before = model.main.script.units.length;
    buttonNamed(props(), 'Dodaj pracownika')?.click();
    const added = model.main.script.units.at(-1);
    expect(model.main.script.units).toHaveLength(before + 1);
    expect(added).toMatchObject({ kind: 'person', seat: 0, profession: 'carrier', work: 'u9' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.addWorker');
    history.undo();
    expect(model.main.script.units).toHaveLength(before);
    pressEscape();
    click(canvas, 1, 1);
    expect(props()?.textContent).toContain('Bez pracy.');
    const work = [...(props()?.querySelectorAll<HTMLElement>('.editor-objects__field') ?? [])].find((each) =>
      each.textContent?.startsWith('Praca'),
    );
    buttonNamed(work, 'Przypisz…')?.click();
    pickAt(seen.pick, 3, 3);
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ work: 'u9' });
    expect(seen.links.at(-1)).toBe(1);
    stage.dispose();
  });
});

describe('the inspector of the kinds a map rarely holds', () => {
  const CART_AT = { col: 7, row: 7 };
  const BEAR_AT = { col: 8, row: 5 };
  /** The fixture's content with a cart of twenty units and one carrier's seat, a carrier who gathers wood,
   *  and the headquarters read as a wonder where a test asks. */
  const choicesWith = (extra: Partial<PlayerChoices> = {}): PlayerChoices => ({
    ...CHOICES,
    goods: [...CHOICES.goods, { slug: 'stone', name: 'Kamień' }],
    gatherGoods: (job) => (job === 'carrier' ? [{ slug: 'wood', name: 'Drewno' }] : []),
    cargo: (vehicle) => (vehicle === 'cart' ? { room: 20, goods: new Set(['wood', 'stone']) } : undefined),
    crewRules: {
      vehicle: (vehicle) =>
        vehicle === 'cart' ? { seats: 1, admits: (job) => job === 'carrier', boarded: false } : undefined,
      jobOf: JOB_OF,
    },
    ...extra,
  });
  const modelWith = (
    units: readonly ScriptDocument['units'][number][],
    placed: (unit: ScriptDocument['units'][number]) => ScriptDocument['units'][number] = (unit) => unit,
  ) => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, units: [...script.units.map(placed), ...units] }, [
      'units',
    ]);
    return model;
  };
  const inspector = (stage: { readonly element: HTMLElement }) =>
    [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__properties')].find(
      (view) => !view.hidden,
    ) ?? null;
  const sections = (stage: { readonly element: HTMLElement }) =>
    [...(inspector(stage)?.querySelectorAll<HTMLElement>('[data-section]') ?? [])].map(
      (section) => section.dataset.section,
    );
  const person = (model: ReturnType<typeof modelWith>, id: string) =>
    model.main.script.units.find(
      (unit): unit is Extract<typeof unit, { kind: 'person' }> => unit.id === id && unit.kind === 'person',
    );

  it('shows a wonder without stock or offers and a monster without goods or a trade to pick', async () => {
    const model = modelWith(
      [{ id: 'u9', kind: 'building', hx: 3, hy: 3, seat: 0, houseType: 'hq', set: 'viking' }],
      (unit) =>
        unit.id === 'u1' ? { id: unit.id, kind: 'monster', hx: 1, hy: 1, seat: 0, species: MONSTER } : unit,
    );
    const choices = choicesWith({
      wonders: [{ slug: 'headquarters', name: 'Piramida', tribe: 'viking' }],
    });
    const { stage, canvas } = await openedStage(model, undefined, undefined, null, choices);
    click(canvas, 3, 3);
    // The fixture's headquarters keeps its workers' posts; a wonder's stock and offers are what leaves.
    expect(sections(stage)).toEqual(['basics', 'people', 'scripts']);
    click(canvas, 1, 1);
    expect(inspector(stage)?.querySelector('.editor-objects__title')?.textContent).toBe('Wężołak');
    expect(sections(stage)).not.toContain('equipment');
    expect(inspector(stage)?.querySelector('[data-key="unit.job"]')).toBeNull();
    stage.dispose();
  });

  it('writes a person’s people only where it is not his seat’s, and turns him into a monster and back', async () => {
    const model = modelWith([]);
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choicesWith());
    const first = () => model.main.script.units.find((unit) => unit.id === 'u1');
    click(canvas, 1, 1);
    pickIn(inspector(stage), 'unit.people', 'Frank');
    expect(first()).toMatchObject({ kind: 'person', tribe: 'frank', profession: 'carrier' });
    // The seat is a viking's, so a viking of it names no people.
    pickIn(inspector(stage), 'unit.people', 'Wiking');
    expect(first()).toEqual({ id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' });
    pickIn(inspector(stage), 'unit.people', 'Wężołak');
    expect(first()).toEqual({ id: 'u1', kind: 'monster', hx: 1, hy: 1, seat: 0, species: MONSTER });
    expect(inspector(stage)?.querySelector('.editor-objects__title')?.textContent).toBe('Wężołak');
    pickIn(inspector(stage), 'unit.people', 'Wiking');
    expect(first()).toMatchObject({ kind: 'person', seat: 0 });
    expect(first()).not.toHaveProperty('tribe');
    for (let step = 0; step < 4; step++) history.undo();
    expect(first()).toEqual({ id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' });
    stage.dispose();
  });

  it('picks who a person is among what his people offers, each pick one undo step that clears the rest', async () => {
    const model = modelWith([]);
    const named: Readonly<Record<string, string>> = { sword_long: 'Długi miecz' };
    const choices = choicesWith({ name: (kind, slug) => named[slug] ?? CHOICES.name(kind, slug) });
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choices);
    const keys = () =>
      [...(inspector(stage)?.querySelectorAll<HTMLElement>('[data-key^="unit."]') ?? [])]
        .map((control) => control.dataset.key)
        .filter((key) => key === 'unit.weapon' || key === 'unit.stage' || key === 'unit.sex');
    click(canvas, 1, 1);
    expect(keys()).toEqual([]);
    pickIn(inspector(stage), 'unit.job', 'Żołnierz');
    expect(person(model, 'u1')).toEqual({
      id: 'u1',
      kind: 'person',
      hx: 1,
      hy: 1,
      seat: 0,
      profession: 'soldier',
    });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.job');
    expect(keys()).toEqual(['unit.weapon']);
    // The weapon is equipment the map gives him, so it is picked among the rest of it.
    expect(
      inspector(stage)?.querySelector('[data-section="equipment"] [data-key="unit.weapon"]'),
    ).not.toBeNull();
    pickIn(inspector(stage), 'unit.weapon', 'Długi miecz');
    expect(person(model, 'u1')).toMatchObject({ profession: 'soldier', equipment: { weapon: 'sword_long' } });
    // A civilian holds no weapon: the change takes it off in the same step.
    pickIn(inspector(stage), 'unit.job', 'Cywil');
    expect(person(model, 'u1')).toEqual({
      id: 'u1',
      kind: 'person',
      hx: 1,
      hy: 1,
      seat: 0,
      profession: 'civilian',
    });
    expect(keys()).toEqual(['unit.stage', 'unit.sex']);
    pickIn(inspector(stage), 'unit.stage', 'dziecko');
    // A child's „Płeć” reads as a child's, in the inspector as on the tile of „Postaw”.
    pickIn(inspector(stage), 'unit.sex', 'dziewczynka');
    expect(person(model, 'u1')).toMatchObject({ profession: 'civilian', stage: 'child', sex: 'female' });
    history.undo();
    expect(person(model, 'u1')).toMatchObject({ profession: 'civilian', stage: 'child' });
    expect(person(model, 'u1')).not.toHaveProperty('sex');
    stage.dispose();
  });

  it('switches a monster among the species and forms of the content, keeping its place and owner', async () => {
    const model = modelWith([], (unit) =>
      unit.id === 'u1' ? { id: unit.id, kind: 'monster', hx: 1, hy: 1, seat: 0, species: MONSTER } : unit,
    );
    const bear = {
      species: 'weresnake_bear',
      tribe: MONSTER,
      job: 'soldier_sword_long',
      name: 'Wężołak',
      form: 'Miś',
    };
    const choices = choicesWith({ monsters: [...CHOICES.monsters, bear] });
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choices);
    click(canvas, 1, 1);
    pickIn(inspector(stage), 'unit.species', 'Wężołak (Miś)');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toEqual({
      id: 'u1',
      kind: 'monster',
      hx: 1,
      hy: 1,
      seat: 0,
      species: 'weresnake_bear',
    });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.job');
    stage.dispose();
  });

  it('holds a gatherer to one good as one undo step, and frees him again', async () => {
    const model = modelWith([]);
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choicesWith());
    click(canvas, 1, 1);
    pickIn(inspector(stage), 'unit.gathers', 'Drewno');
    expect(person(model, 'u1')?.gathers).toBe('wood');
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.gathers');
    pickIn(inspector(stage), 'unit.gathers', 'wszystko');
    expect(person(model, 'u1')).not.toHaveProperty('gathers');
    stage.dispose();
  });

  it('counts a cart’s room in the order the game loads, and seats and unseats its crew', async () => {
    const model = modelWith([
      {
        id: 'u8',
        kind: 'vehicle',
        hx: CART_AT.col,
        hy: CART_AT.row,
        seat: 0,
        tribe: 'viking',
        vehicleType: 'cart',
        stock: [
          { good: 'wood', amount: 15 },
          { good: 'stone', amount: 10 },
          { good: 'iron', amount: 1 },
        ],
      },
    ]);
    const { stage, history, seen, canvas } = await openedStage(
      model,
      undefined,
      undefined,
      null,
      choicesWith(),
    );
    click(canvas, CART_AT.col, CART_AT.row);
    const cargo = () => inspector(stage)?.querySelector<HTMLElement>('[data-section="cargo"]');
    // The wood loads whole, five of the stone, and the cart does not carry iron.
    expect(cargo()?.textContent).toContain('Gra załaduje 20 z 20');
    expect(
      [...(cargo()?.querySelectorAll('.editor-players__converted') ?? [])].map((note) => note.textContent),
    ).toEqual([
      'Zmieści się 5: reszty gra nie załaduje.',
      'Ten wehikuł tego nie wozi: gra pominie ten towar.',
    ]);
    cargo()?.querySelector<HTMLButtonElement>('[data-key="unit.cargo.iron.remove"]')?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u8')).toMatchObject({
      stock: [
        { good: 'wood', amount: 15 },
        { good: 'stone', amount: 10 },
      ],
    });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.cargo');

    const crew = () => inspector(stage)?.querySelector<HTMLElement>('[data-section="crew"]');
    const pickAt = (col: number, row: number): void => {
      const { pick } = seen;
      if (pick === null || pick.tool === true) throw new Error('no banner pick armed');
      pick.picked({ col, row }, 0, { alt: false, clientX: col, clientY: row });
    };
    expect(crew()?.textContent).toContain('Nikt nie jest w załodze.');
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.add"]')?.click();
    pickAt(1, 1);
    expect(person(model, 'u1')?.crews).toEqual({ vehicle: 'u8' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.crew');
    expect(crew()?.textContent).toContain('Zajęte miejsca: 1 z 1.');
    // The carrier on (4, 2) is player 1's: the game seats only people of the cart's owner.
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.add"]')?.click();
    pickAt(4, 2);
    expect(person(model, 'u2')).not.toHaveProperty('crews');
    expect(crew()?.textContent).toContain('Nie zmieniono: wehikuł należy do innego gracza.');
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.inside.0"]')?.click();
    expect(person(model, 'u1')?.crews?.inside).toBe(true);
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.remove.0"]')?.click();
    expect(person(model, 'u1')).not.toHaveProperty('crews');
    stage.dispose();
  });

  it('sets an animal’s flag, and steps a person’s fight experience past the catapult’s, which the game keeps apart', async () => {
    const model = modelWith([
      { id: 'u7', kind: 'animal', hx: BEAR_AT.col, hy: BEAR_AT.row, seat: 'wild', species: 'bears' },
    ]);
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: script.units.map((unit) =>
          unit.id === 'u1' && unit.kind === 'person'
            ? {
                ...unit,
                experience: [
                  { track: FIGHT_TRACK, amount: 20 },
                  { track: CATAPULT_TRACK, amount: 500 },
                ],
              }
            : unit,
        ),
      },
      ['units'],
    );
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choicesWith());
    click(canvas, BEAR_AT.col, BEAR_AT.row);
    inspector(stage)?.querySelector<HTMLButtonElement>('[data-key="animal.behaviour.neverBreeds"]')?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u7')).toMatchObject({
      behavior: ['neverBreeds'],
    });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.animalBehaviour', params: { count: 1 } });
    click(canvas, 1, 1);
    const field = (key: string) => inspector(stage)?.querySelector<HTMLInputElement>(`[data-key="${key}"]`);
    expect([
      field('unit.experience.fight.count')?.value,
      field('unit.experience.catapult.count')?.value,
    ]).toEqual(['20', '500']);
    inspector(stage)?.querySelector<HTMLButtonElement>('[data-key="unit.experience.fight.more"]')?.click();
    expect(person(model, 'u1')?.experience).toEqual([
      { track: FIGHT_TRACK, amount: 30 },
      { track: CATAPULT_TRACK, amount: 500 },
    ]);
    stage.dispose();
  });
});

describe('a building’s set, look and stage', () => {
  const PYRAMID = 'pyramid';
  const PYRAMID_STAGES = 3;
  /** The looks of the fixture: the Vikings' headquarters plain, as a hall and burnt, which only maps place;
   *  an older Viking set with its own; and a pyramid of three stages every nation shares. */
  const LOOKS = [
    { set: 'viking', houseType: HQ, variant: undefined, stages: 1, mapOnly: false },
    { set: 'viking', houseType: HQ, variant: 'hall', stages: 1, mapOnly: false },
    { set: 'viking', houseType: HQ, variant: 'burnt', stages: 1, mapOnly: true },
    { set: 'viking_old', houseType: HQ, variant: undefined, stages: 1, mapOnly: false },
    { set: 'wonders', houseType: PYRAMID, variant: undefined, stages: PYRAMID_STAGES, mapOnly: false },
  ];
  const SETS = [
    { id: 'viking', nation: 'viking' },
    { id: 'viking_old', nation: 'viking' },
    { id: 'wonders', nation: undefined },
  ];
  const lookHouse = (look: (typeof LOOKS)[number], stage = 0) => ({
    houseType: look.houseType,
    set: look.set,
    ...(look.variant === undefined ? {} : { variant: look.variant }),
    ...(stage > 0 ? { stage } : {}),
  });
  const pair = (set: string, houseType: string) =>
    LOOKS.filter((look) => look.set === set && look.houseType === houseType);
  const placed = (set: string, houseType: string) => {
    const look = pair(set, houseType).find((each) => !each.mapOnly);
    return look === undefined ? undefined : lookHouse(look, houseType === PYRAMID ? look.stages - 1 : 0);
  };
  const choices: PlayerChoices = {
    ...CHOICES,
    wonders: [{ slug: PYRAMID, name: 'Piramida', tribe: '' }],
    name: (kind, slug) =>
      slug === PYRAMID ? 'Piramida' : slug === HQ ? 'Kwatera' : CHOICES.name(kind, slug),
    houseType: (house) =>
      house.houseType === PYRAMID
        ? { building: PYRAMID, look: 2, typeId: 2, tribe: 1, record: PYRAMID }
        : CHOICES.houseType(house),
    houseNation: (house) => SETS.find(({ id }) => id === house.set)?.nation,
    buildingSets: SETS,
    typesIn: (set) => [...new Set(LOOKS.filter((look) => look.set === set).map((look) => look.houseType))],
    setsWith: (houseType) => SETS.filter(({ id }) => pair(id, houseType).length > 0),
    looksOf: (house) =>
      pair(house.set, house.houseType).map((look) => ({
        house: lookHouse(look),
        variant: look.variant,
        stages: look.stages,
        mapOnly: look.mapOnly,
      })),
    houseIn: placed,
    inSet: (house, set) => {
      const look = pair(set, house.houseType).find((each) => each.variant === house.variant);
      return look === undefined ? placed(set, house.houseType) : lookHouse(look);
    },
  };
  const tiles = (stage: HTMLElement) =>
    [
      ...stage.querySelectorAll(
        '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) :is(.editor-objects__heading, .editor-objects__label)',
      ),
    ].map((node) => node.textContent);

  it('lists the buildings by set, every set of a seat’s people and the shared ones, and places the look and stage picked', async () => {
    const opened = await openedStage(undefined, undefined, undefined, null, choices);
    const { stage, model, history } = opened;
    toolTile(stage.element, PLACE_TOOL)?.click();
    chooseChip(stage.element, 'Budynki');
    // A second set of one people is named by its id; a set every nation shares by its own name.
    expect(tiles(stage.element)).toEqual([
      'Wiking',
      'Kwatera',
      'Wiking (viking_old)',
      'Kwatera',
      'Cuda świata',
      'Piramida',
    ]);
    chooseTile(stage.element, 'Kwatera');
    const looks = () => [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        '.editor-objects__placing-look .editor-objects__look',
      ),
    ];
    // The burnt look is offered, marked as one only maps place.
    expect(looks().map((look) => [look.textContent, look.getAttribute('aria-checked')])).toEqual([
      ['', 'true'],
      ['hall', 'false'],
      ['burnttylko mapa', 'false'],
    ]);
    looks()[1]?.click();
    const { pick } = opened.seen;
    if (pick === null) throw new Error('the stage armed nothing');
    pick.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({
      kind: 'building',
      set: 'viking',
      variant: 'hall',
    });
    // A wonder starts finished; the stage picked puts it up as its ruin.
    chooseTile(stage.element, 'Piramida');
    const stageControl = '.editor-objects__placing-look';
    expect(stage.element.querySelector(`${stageControl} [data-key="unit.stage"]`)?.textContent).toContain(
      '3: ukończony',
    );
    pickIn(stage.element.querySelector(stageControl), 'unit.stage', '1: ruina');
    pick.picked({ col: 7, row: 7 }, 1, { alt: false, clientX: 0, clientY: 0 });
    const pyramid = model.main.script.units.at(-1);
    expect(pyramid).toMatchObject({ kind: 'building', houseType: PYRAMID, set: 'wonders' });
    expect(pyramid).not.toHaveProperty('stage');
    expect(history.nextUndo?.name.key).toBe('objects.steps.place');
    stage.dispose();
  });

  it('moves a placed building to another set, look and stage, one undo step each', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const added = [
      { id: 'u8', kind: 'building', hx: 3, hy: 3, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u9', kind: 'building', hx: 7, hy: 7, seat: 0, houseType: PYRAMID, set: 'wonders', stage: 2 },
    ] as const;
    model.setDocument(null, 'script', { ...script, units: [...script.units, ...added] }, ['units']);
    const { stage, history, canvas } = await openedStage(model, undefined, undefined, null, choices);
    const unit = (id: string) => model.main.script.units.find((each) => each.id === id);
    const inspector = () =>
      [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__properties')].find(
        (view) => !view.hidden,
      ) ?? null;
    click(canvas, 3, 3);
    inspector()?.querySelector<HTMLButtonElement>('[data-key="unit.look.hall"]')?.click();
    expect(unit('u8')).toMatchObject({ set: 'viking', variant: 'hall' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.look');
    pickIn(inspector(), 'unit.set', 'Wiking (viking_old)');
    expect(unit('u8')).toMatchObject({ set: 'viking_old' });
    expect(unit('u8')).not.toHaveProperty('variant');
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.set');
    click(canvas, 7, 7);
    pickIn(inspector(), 'unit.stage', '2: w budowie');
    expect(unit('u9')).toMatchObject({ stage: 1 });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.stage');
    stage.dispose();
  });

  it('places an infinite deposit from a set of deposits on meadow with full level and ∞ badge', async () => {
    const irons = landscapeKinds({
      goods: [],
      landscape: [{ typeId: 17, id: 'iron_mine', maxValency: 6, allowedOnEverything: true }],
      landscapeGfx: ['iron 01', 'iron 02'].map((editName) => ({
        editName,
        logicType: 17,
        maxValency: 6,
        frames: [0, 1, 2, 3, 4, 5],
      })),
    });
    const ironKind = irons.get('iron 01');
    const otherIron = irons.get('iron 02');
    if (ironKind === undefined || otherIron === undefined) throw new Error('missing iron kind');
    const ironEntry = (kind: LandscapeKind, label: string): LandscapeEntry => ({
      thing: 'landscape',
      kind,
      label,
      gameName: null,
      level: { kind: 'amount', good: 'Żelazo', goodId: 'iron' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: null,
      search: { name: ['złoże', 'żelaza'], graphic: [kind.name], place: [] },
    });
    const model = openMapModel(openedFixture().map);
    const { stage, seen } = await openedStage(
      model,
      undefined,
      undefined,
      null,
      CHOICES,
      [ironEntry(ironKind, 'Złoże żelaza 1'), ironEntry(otherIron, 'Złoże żelaza 2')],
      [
        row('Iron ore', [
          ['iron 01', 2, 1],
          ['iron 02', 2, 1],
        ]),
      ],
    );
    chooseChip(stage.element, 'Złoża');
    chooseTile(stage.element, 'Złoża żelaza');
    key('p');
    // Single placing of a set of deposits shows the infinite toggle.
    const infiniteSwitch = stage.element.querySelector<HTMLButtonElement>(
      `.editor-objects__card [data-key="${OPTION_KEYS.infinite}"]`,
    );
    expect(infiniteSwitch).not.toBeNull();
    expect(infiniteSwitch?.closest('[hidden]')).toBeNull();
    infiniteSwitch?.click();
    const { pick } = seen;
    if (pick === null) throw new Error('the stage armed nothing');
    pick.picked(FREE_NODE, 1, { alt: false, clientX: 0, clientY: 0 });
    const at = FREE_NODE.row * model.main.terrain.width * HALF_CELLS_PER_CELL + FREE_NODE.col;
    expect(model.main.terrain.lanes.objectInfinite[at]).toBe(IN_SET);
    expect(model.main.terrain.lanes.objectLevel[at]).toBe(ironKind.highest);
    stage.dispose();
  });
});
