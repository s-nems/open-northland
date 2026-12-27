import { createHistory } from '@open-northland/editor/history';
import { openMapModel, scopeOf } from '@open-northland/editor/model';
import {
  departmentOf,
  type LandscapeGroupRow,
  type LandscapeKind,
  landscapeKinds,
  listedLevels,
  OBJECT_SECTIONS,
  ownAssortments,
  packAssortments,
} from '@open-northland/editor/objects';
import { groundTable } from '@open-northland/map-format';
import { halfCellToScreen } from '@open-northland/render';
import type { Tile } from '@open-northland/world-view/picking';
import { afterEach, beforeEach, vi } from 'vitest';
import { openedFixture, type SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { BRUSH_KEYS } from '../../src/controls/tool-card/brush-rows.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import type { NodeRange } from '../../src/layers/range.js';
import type { MapPick } from '../../src/shell/map/armed.js';
import type { MapPlace } from '../../src/shell/map/show-on-map.js';
import { assortmentEntries } from '../../src/stages/objects/catalogue/assortments.js';
import type { CatalogueEntry, LandscapeEntry } from '../../src/stages/objects/catalogue/entries.js';
import { createObjectClipboard, type ObjectClipboard } from '../../src/stages/objects/select/clipboard.js';
import { createObjectsStage, REPLACE_KEY } from '../../src/stages/objects/stage.js';
import { MODE_KEY } from '../../src/stages/objects/tools/mode-strip.js';
import type { PlayerChoices } from '../../src/units/choices.js';
import { stubClothing } from './clothing.js';
import { CHOICES, MONSTER, WORLD } from './players-stage.js';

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
export const TREE = TREES.get('beech 01');
export const SECOND_TREE = TREES.get('beech 02');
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
/** The fixture's node 0 holds nothing. */
export const FREE_NODE = { col: 0, row: 0 };
/** The names of the pointer, „Postaw” and „Gumka” on the stage's tool tiles. */
export const POINTER_TOOL = 'Wskaźnik';
const PLACE_TOOL = 'Postaw';
export const ERASE_TOOL = 'Gumka';
/** The tool tile of `root` named `name`. */
export function toolTile(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('.editor-objects__tool')].find(
    (tile) => tile.textContent?.includes(name) === true,
  );
}
/** A meadow wide enough for a stroke's stamps to sow before it ends, and a stroke's seed. */
export const MEADOW_SIZE = 12;
/** A meadow of 230 x 230 cells, whose every node holds a tree: more than a selection holds. */
export const CROWDED_SIZE = 230;
/** Longer than the pointer rests on a node before a drop there is planned. */
export const REST_MS = 200;
export const FAR_NODE = 20;
export const STROKE_SEED = 7;
/** A row of the pack's lists as the content holds it. */
export const row = (name: string, items: readonly [string, number, number][]): LandscapeGroupRow => ({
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

/** The stages a test opened, disposed after it as the terrain stage's are. */
const opened: { dispose(): void }[] = [];

export async function openObjectsStage(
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
  opened.push(stage);
  document.body.append(stage.element);
  stage.opened();
  return { stage, model, history, canvas, seen };
}

/** The stage open with „Postaw” taken up, which arms the map. */
export async function placingStage() {
  const opened = await openObjectsStage();
  toolTile(opened.stage.element, PLACE_TOOL)?.click();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the stage armed nothing');
  return { ...opened, pick };
}

/** The soldier class of the fixture's long sword, the weapon a soldier placed as it holds. */
const SWORDSMAN = 'soldier_sword_long';
export const SWORD = 'sword_long';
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
export const UNPLAYED_TRADE = 'scribe';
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
export const ARMED_AT = [
  { col: 5, row: 5 },
  { col: 7, row: 7 },
];
export const BARE_AT = { col: 11, row: 11 };
export const WOMAN_AT = { col: 9, row: 9 };

/** The stage with „Postaw” taken up, offering {@link ARMED_CHOICES}. */
export async function armedStage() {
  const opened = await openObjectsStage(undefined, undefined, undefined, null, ARMED_CHOICES);
  toolTile(opened.stage.element, PLACE_TOOL)?.click();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the stage armed nothing');
  return { ...opened, pick };
}
/** Pick the choice labelled `label` of the dropdown `key` within `root`. */
export function pickIn(root: HTMLElement | null, key: string, label: string): void {
  const option = [
    ...(root?.querySelectorAll<HTMLElement>(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`) ?? []),
  ].find((node) => node.textContent?.startsWith(label));
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  option.click();
}

/** The labels of the catalogue's tiles shown. */
export const shownTiles = (stage: HTMLElement): (string | null)[] =>
  [
    ...stage.querySelectorAll(
      '.editor-objects__picker:not([hidden]) .editor-objects__group:not([hidden]) .editor-objects__tile .editor-objects__label',
    ),
  ].map((label) => label.textContent);
/** Choose the tile of „Ludzie” labelled `tile` and its list `key`'s entry `label`, the soldier's weapon
 *  under „Broń”. */
export function choosePerson(stage: HTMLElement, tile: string, label: string, key = 'unit.weapon'): void {
  chooseTile(stage, tile);
  pickIn(stage.querySelector('.editor-objects__kit'), key, label);
}
/** Choose the catalogue's tile labelled `label`, „Postaw” taken up first. */
export function chooseTile(stage: HTMLElement, label: string): void {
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
export function chooseChip(stage: HTMLElement, label: string): void {
  const chip = (text: string) =>
    [...stage.querySelectorAll<HTMLButtonElement>(TREE_CHIPS)].find(
      (one) => one.textContent === text && one.closest('[hidden]') === null,
    );
  const section = OBJECT_SECTIONS.find((id) => TREE_WORDS.sections[id].label === label);
  if (chip(label) === undefined && section !== undefined)
    chip(TREE_WORDS.departments[departmentOf(section)].label)?.click();
  chip(label)?.click();
}
/** Which way „Postaw” places, as its switch shows it pressed. */
export const modeShown = (stage: HTMLElement): string | null =>
  stage.querySelector(`[data-key="${MODE_KEY}"] [aria-pressed="true"]`)?.textContent ?? null;
/** The slider of the brush's size, whichever tool's brush shows. */
export const brushSizeSlider = (stage: HTMLElement): HTMLInputElement | null =>
  stage.querySelector<HTMLInputElement>(`[data-key="${BRUSH_KEYS.size}"]`);
/** „Zastępuj”, the one switch of both ways of placing: whether it is on, null while it does not show. */
export const replacing = (
  stage: HTMLElement,
): { readonly on: boolean; readonly control: HTMLElement } | null => {
  const control = stage.querySelector<HTMLElement>(`[data-key="${REPLACE_KEY}"]`);
  return control === null || control.closest('[hidden]') !== null
    ? null
    : { on: control.ariaChecked === 'true', control };
};

/** Open „Znajdź na mapie” and choose the entry labelled `label`. */
export function chooseFound(stage: HTMLElement, label: string): void {
  stage.querySelector<HTMLButtonElement>('.editor-objects__foot .on-res-select-btn')?.click();
  [...stage.querySelectorAll<HTMLButtonElement>('.editor-objects__foot [role="option"]')]
    .find((row) => row.textContent === label)
    ?.click();
}

/** A press of the left button at node `(col, row)`, which the stage's map reads as the client point. */
export const press = (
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
export const click = (canvas: HTMLCanvasElement, col: number, row: number, shiftKey = false): void => {
  press(canvas, 'pointerdown', col, row, 1, shiftKey);
  press(canvas, 'pointerup', col, row, 0, shiftKey);
  press(canvas, 'click', col, row, 0, shiftKey);
};
/** A drag of the left button from one node to another, released there. */
export const drag = (
  canvas: HTMLCanvasElement,
  from: { col: number; row: number },
  to: { col: number; row: number },
): void => {
  press(canvas, 'pointerdown', from.col, from.row);
  press(canvas, 'pointermove', to.col, to.row);
  press(canvas, 'pointerup', to.col, to.row, 0);
  press(canvas, 'click', to.col, to.row, 0);
};
export const pressEscape = (): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
};
/** The fixture's six nodes a row. */
export const NODE_WIDTH = 6;

/** The fixture's tree on node (2, 0), its stone on (3, 1) and an empty node (0, 2). */
export const TREE_AT = { col: 2, row: 0 };
export const STONE_AT = { col: 3, row: 1 };
export const EMPTY_AT = { col: 0, row: 2 };
/** The empty node east of the stone. */
export const BESIDE_STONE = { col: 4, row: 1 };
export const nodeOf = ({ col, row }: { col: number; row: number }) => row * NODE_WIDTH + col;
/** The stage open with „Zaznacz” taken up. */
export async function selectingStage(...args: Parameters<typeof openObjectsStage>) {
  const opened = await openObjectsStage(...args);
  toolTile(opened.stage.element, POINTER_TOOL)?.click();
  return opened;
}
export const key = (key: string, modifiers: { ctrlKey?: boolean } = {}): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers }));
};

/** Stub what jsdom lays out nothing for, and clear the page after each test. */
/** Stub what jsdom lacks, and dispose each opened stage after its test. */
export function useObjectsStageDom(): void {
  beforeEach(() => {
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
  });
  afterEach(() => {
    for (const stage of opened.splice(0)) stage.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
}
