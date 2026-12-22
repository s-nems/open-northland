import type { Seat, SubMapId } from '@open-northland/data';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { groundTable, type ListingType, type Rule, type ScriptDocument } from '@open-northland/map-format';
import type { Tile } from '@open-northland/world-view/picking';
import { vi } from 'vitest';
import { PEOPLE } from '../../../editor/test/fixtures/people.js';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import type { NodeRange } from '../../src/layers/range.js';
import type { MapMarks, PlaceMark, RouteMark } from '../../src/marks/layer.js';
import type { RulesMap } from '../../src/marks/rule-marks.js';
import type { ContentChoices } from '../../src/reading/choices.js';
import type { ContentNames } from '../../src/reading/content-names.js';
import type { GameSoundPlayer } from '../../src/shell/game-sound.js';
import type { BannerPick } from '../../src/shell/map/armed.js';
import type { MapPlace } from '../../src/shell/map/show-on-map.js';
import type { EquipmentContent } from '../../src/stages/objects/owned/equipment.js';
import type { PlanGuest } from '../../src/stages/rules/flow/editing/form-pane.js';
import type { FlowLevel } from '../../src/stages/rules/flow/layout.js';
import { sliderPosition } from '../../src/stages/rules/flow/scale.js';
import type { FlowPresence } from '../../src/stages/rules/flow/window.js';
import { createRulesStage, type RulesStage } from '../../src/stages/rules/stage.js';
import { stubClothing } from './clothing.js';
import { testSoundPlayer } from './game-sounds.js';
import { type FakeQuestionFiles, fakeQuestionFiles } from './question-files.js';

/** Content names as stored, which the Rules stage's tests read back. */
export const STORED_NAMES: ContentNames = {
  content: (_kind, name) => name,
  stance: (stance) => stance,
  sound: () => undefined,
  chestType: (contents) => (contents === 'empty' ? undefined : contents),
  clothing: (recipes) => recipes.join(', '),
  people: PEOPLE,
};
/** Content that offers the rule forms nothing. */
export const NO_CHOICES: ContentChoices = {
  tribes: [],
  soldiers: [],
  buildings: [],
  ships: [],
  equipment: [],
  weapons: [],
  arming: () => [],
  species: [],
  wildSpecies: [],
  jobs: [],
  ages: [],
  vehicles: [],
  goods: [],
  tributeGoods: [],
  houses: [],
  landscapes: [],
  chests: [],
  sounds: [],
  tintPalette: [],
  offersOf: () => ({ professions: [], weapons: [], unarmed: false, heroes: [], civilians: [] }),
  monsters: [],
  equipSlot: () => undefined,
};
/** Content in which nobody may hold a good. */
export const NO_EQUIPMENT: EquipmentContent = {
  choices: {
    equipment: { held: () => [], holds: () => false, wearer: () => 'civilian', classWeapon: () => undefined },
    name: () => undefined,
  },
  goodIcons: () => {},
};
/** The ground of the fixture's patterns: a meadow and water. */
export const FIXTURE_GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
/** Design px the rule list's view is tall: every line of the fixture fits. */
export const VIEW_HEIGHT = 600;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

/** A screen whose pixel ratio never changes. */
const STILL_SCREEN = (): Pick<MediaQueryList, 'addEventListener' | 'removeEventListener'> => ({
  addEventListener: () => {},
  removeEventListener: () => {},
});

/**
 * What jsdom lacks for the Rules stage: a size for the rule list's view, no resize observer, a screen
 * that keeps its pixel ratio, a modal dialog that opens and closes, and scrolling into view. Call in
 * `beforeEach`; `vi.restoreAllMocks()` and `vi.unstubAllGlobals()` undo it.
 */
export function stubRulesLayout(): void {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.stubGlobal('matchMedia', STILL_SCREEN);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.scrollIntoView = () => {};
}

/** A map that keeps what the stage last showed and armed, so a test can pick on it. */
export interface FakeMap extends RulesMap {
  readonly marks: () => MapMarks | null;
  readonly previewed: () => PlaceMark | RouteMark | null;
  readonly revealed: () => readonly (readonly [number, number])[];
  /** Every box of nodes the stage asked the view to fit, in order. */
  readonly fitted: () => readonly NodeRange[];
  /** Every place „Pokaż na mapie” moved the view to, in order. */
  readonly placesShown: () => readonly MapPlace[];
  /** Make the view show every node, or none. */
  showAll(on: boolean): void;
  /** How many times a view the stage kept was brought back. */
  readonly viewsBack: () => number;
  readonly armed: () => BannerPick | null;
  /** A press on node `from`, the pointer moved to node `to` and released there, with Alt held or not:
   *  the gesture a pick that follows the pointer reads. */
  stroke(from: Tile, to?: Tile, alt?: boolean): void;
  /** A press on node `(col, row)` dragged `size` hexes, released, as the armed map takes it. */
  click(col: number, row: number, size?: number): void;
}

/** Owners in their seat's number, so a mark's colour tells its owner. */
export function fakeMap(): FakeMap {
  let marks: MapMarks | null = null;
  let previewed: PlaceMark | RouteMark | null = null;
  const revealed: (readonly [number, number])[] = [];
  const fitted: NodeRange[] = [];
  const placesShown: MapPlace[] = [];
  /** The fake view shows nothing until a test says it shows everything. */
  let showsAll = false;
  /** How many times a kept view was brought back. */
  let viewsBack = 0;
  let armed: BannerPick | null = null;
  return {
    show: (next) => {
      marks = next;
    },
    preview: (mark) => {
      previewed = mark;
    },
    previewPlan: () => undefined,
    reveal: (hx, hy) => {
      revealed.push([hx, hy]);
    },
    fit: (box) => {
      fitted.push(box);
    },
    shows: () => showsAll,
    showPlace: (place) => {
      placesShown.push(place);
    },
    placesShown: () => placesShown,
    keepView: () => () => {
      viewsBack += 1;
    },
    viewsBack: () => viewsBack,
    showAll(on) {
      showsAll = on;
    },
    arm: (pick) => {
      armed?.cancelled();
      if (pick.tool === true) throw new Error('the rules stage arms only picks with a banner');
      armed = pick;
    },
    cancel: () => {
      const ending = armed;
      armed = null;
      ending?.cancelled();
    },
    release: () => {
      armed = null;
    },
    ownerColour: (player) => player,
    objectAt: () => null,
    marks: () => marks,
    previewed: () => previewed,
    revealed: () => revealed,
    fitted: () => fitted,
    armed: () => armed,
    click(col, row, size = 0) {
      const landing = armed;
      if (landing === null) throw new Error('the map is not armed');
      if (!landing.stays) armed = null;
      landing.picked({ col, row }, size, { alt: false, clientX: col, clientY: row });
    },
    stroke(from, to = from, alt = false) {
      const landing = armed;
      if (landing === null) throw new Error('the map is not armed');
      landing.dragging?.(from, 0);
      landing.hovering?.(to, false);
      landing.picked(to, 0, { alt, clientX: to.col, clientY: to.row });
    },
  };
}

export interface OpenedStage {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: RulesStage;
  /** Every toast the stage showed, in order. */
  readonly toasts: string[];
  /** The toasts among them that offer „Cofnij”. */
  readonly undoToasts: string[];
  /** Every stage the Rules stage asked to open, a briefing page as `texts:<page>` and a text's row as
   *  `text:<id>`. */
  readonly opens: string[];
  /** The trail each page or text opened in Teksty i pliki leaves, and the way back it gives the keyboard. */
  readonly travels: { readonly trail: string; readonly back: () => void }[];
  readonly map: FakeMap;
  /** The player of the game's sounds over the content's sound choices. */
  readonly sounds: GameSoundPlayer;
  /** Each film a film's list played, by id and title. */
  readonly watched: { readonly id: string; readonly title: string }[];
  /** Every trail the stage left, its label, its way back and whether the stage took it away. */
  readonly trails: {
    readonly label: string;
    readonly back: { readonly label: string; readonly run: () => void };
    left: boolean;
  }[];
  /** What „Przebieg” told the map's layers it shows, in order. */
  readonly presences: FlowPresence[];
  /** The map's files a question's picture slot reads, and the uploads it asked for. */
  readonly files: FakeQuestionFiles;
}

/** A stand-in for the Gracze stage's plan editor: its element at home in a box of its own, each seat
 *  and path it was asked to show, and a way to select another seat or none behind the pane. */
export interface FakePlanGuest extends PlanGuest {
  readonly homeBox: HTMLElement;
  readonly shows: { readonly seat: Seat; readonly path: readonly (string | number)[] | null }[];
  /** Its stage selects `seat`, or none for null, and draws it. */
  select(seat: Seat | null): void;
}

export function fakePlanGuest(): FakePlanGuest {
  const homeBox = document.createElement('div');
  const element = document.createElement('div');
  element.className = 'test-plan-guest';
  homeBox.append(element);
  const shows: FakePlanGuest['shows'] = [];
  let selected: Seat | null = null;
  let changed = (): void => {};
  return {
    element,
    homeBox,
    shows,
    home: () => homeBox.append(element),
    show(seat, path) {
      shows.push({ seat, path });
      selected = seat;
      changed();
    },
    popover: () => false,
    seat: () => selected,
    listen(next) {
      changed = next;
    },
    select(seat) {
      selected = seat;
      changed();
    },
  };
}

/** The fixture's rules script with seat 2 running seat 1's plan too: two plan cards. */
export function twoPlansScript(): ScriptDocument {
  const script = rulesScript();
  const plan = script.computer[0];
  if (plan === undefined) throw new Error('the fixture has no plan');
  return { ...script, computer: [plan, { ...plan, seat: 2 }] };
}

/** The Rules stage in Polish over the fixture's rules script, folder „Start” r1 to r3 and folder
 *  „Koniec” r4, r5, or over `script`, offering `choices` from the content and equipping people with
 *  `equipment`; on the fixture's sub-map `subMap`, whose script has one folder without rules, where one
 *  is given; „Przebieg” holds `guest` as the plan editor. */
export async function openRulesStage(
  script: ScriptDocument = rulesScript(),
  choices: ContentChoices = NO_CHOICES,
  subMap: SubMapId | null = null,
  equipment: EquipmentContent = NO_EQUIPMENT,
  guest: PlanGuest = fakePlanGuest(),
  subScript?: ScriptDocument,
): Promise<OpenedStage> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script, subScript);
  const history = createHistory();
  const toasts: string[] = [];
  const undoToasts: string[] = [];
  const opens: string[] = [];
  const travels: OpenedStage['travels'] = [];
  const map = fakeMap();
  const sounds = testSoundPlayer(choices.sounds);
  const watched: OpenedStage['watched'] = [];
  const trails: OpenedStage['trails'] = [];
  const presences: FlowPresence[] = [];
  const files = fakeQuestionFiles(model, words);
  const stage = createRulesStage({
    words,
    model,
    scope: scopeOf(model, subMap),
    moves: { light: () => undefined, at: () => null },
    history,
    content: STORED_NAMES,
    choices,
    isHeadquarters: (house) => house.houseType.endsWith(' hq'),
    equipment,
    clothing: stubClothing(),
    grounds: FIXTURE_GROUNDS,
    frame: () => document.body,
    mapView: () => document.body,
    scale: () => 1,
    toast(text, actions) {
      toasts.push(text);
      const offered = actions === undefined ? [] : 'run' in actions ? [actions] : actions;
      if (offered.some((action) => action.label === words.shell.undo)) undoToasts.push(text);
    },
    undo: () => history.undo(),
    openStage: (next) => opens.push(next),
    openPage(page, trail, back) {
      opens.push(`texts:${page}`);
      travels.push({ trail, back });
    },
    openPlan: (use) => opens.push(`plan:${use.seat}`),
    openText(text, trail, back) {
      opens.push(`text:${text}`);
      travels.push({ trail, back });
    },
    openRuleIn: (into, rule) => opens.push(`rule:${into ?? 'main'}:${rule}`),
    map,
    sounds,
    filmPreview: {
      play: (id, title) => {
        watched.push({ id, title });
        return true;
      },
      dispose: () => {},
    },
    housePicture: () => false,
    files: () => files.files,
    trail(label, back) {
      const entry = { label, back, left: false };
      trails.push(entry);
      return {
        leave() {
          entry.left = true;
        },
      };
    },
    plan: () => guest,
    flowPresence: (shown) => presences.push(shown),
    keyboardBack: () => {},
  });
  document.body.append(stage.element);
  // Shown, as the shell opens it.
  stage.opened();
  stage.showProblems([]);
  return {
    words,
    model,
    history,
    stage,
    toasts,
    undoToasts,
    opens,
    travels,
    map,
    sounds,
    watched,
    trails,
    presences,
    files,
  };
}

export const ruleRows = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-rules__row')];
/** The run numbers of the rows the list draws. */
export const ruleNumbers = () =>
  ruleRows().map((each) => each.querySelector('.editor-rules__number')?.textContent);
/** What the count line says of a narrowed list. */
export const listSummary = () => document.querySelector('.editor-rules__summary')?.textContent;
/** The row of the rule numbered `number` in run order. */
export function ruleRow(number: number): HTMLButtonElement {
  const found = ruleRows().find(
    (each) => each.querySelector('.editor-rules__number')?.textContent === String(number),
  );
  if (found === undefined) throw new Error(`no row ${number}`);
  return found;
}
/** The button whose text is `name`, else the first one so labelled, as a glyph button is. */
export function buttonNamed(name: string): HTMLButtonElement {
  const buttons = [...document.querySelectorAll('button')];
  const found =
    buttons.find((node) => node.textContent?.trim() === name) ??
    buttons.find((node) => node.getAttribute('aria-label') === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}
/** Open „Dodaj” of the tab of things shown and give its menu's entry named `name`; „Dodaj” itself on a
 *  tab of one kind, which has no menu. */
export function addEntry(name: string): HTMLButtonElement {
  const add = document.querySelector<HTMLButtonElement>('.editor-things:not([hidden]) .editor-things__add');
  if (add === null) throw new Error('no add button');
  if (!add.hasAttribute('aria-haspopup')) return add;
  click(add);
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.editor-things__addmenu:not([hidden]) .editor-things__kind',
    ),
  ].find((each) => each.querySelector('.editor-things__kind-name')?.textContent === name);
  if (found === undefined) throw new Error(`no entry ${name}`);
  return found;
}
/** Add a thing of the kind named `name` through „Dodaj” of the tab of things shown. */
export function addThing(name: string): void {
  click(addEntry(name));
}
/** Picks the choice of the dropdown keyed `key` inside `root` whose label starts with `label`. */
export function pickChoice(key: string, label: string, root: ParentNode = document): void {
  const option = [...root.querySelectorAll(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`)].find(
    (node) => node.textContent?.startsWith(label),
  );
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  click(option);
}
export const click = (node: Element, keys: MouseEventInit = {}) =>
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
/** Move the pointer over `node` of the open flow, which lights nothing under a pointer that has not moved
 *  since the window opened. */
export function movePointer(node: Element): void {
  for (const clientX of [1, 2])
    node.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX }));
}
export const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
/** Zoom the open „Przebieg” window to `scale` (`scale.ts`) with its slider, as a drag on it does. */
export function zoomFlow(scale: number): void {
  const slider = document.querySelector<HTMLInputElement>('.editor-flow__zoom-slider');
  if (slider === null) throw new Error('no zoom slider in the flow window');
  slider.value = String(sliderPosition(scale));
  slider.dispatchEvent(new Event('input'));
}
/** The open „Przebieg” window back at 100 % with Ctrl + 0. */
export function unzoomFlow(): void {
  const flowWindow = document.querySelector('.editor-flow-window');
  if (flowWindow === null) throw new Error('no flow window');
  key(flowWindow, { key: '0', ctrlKey: true });
}
/** The head's level buttons by the level each shows. */
const LEVEL_BUTTONS: Readonly<Record<FlowLevel, string>> = {
  full: 'Karty',
  compact: 'Wiersze',
  overview: 'Przegląd',
};
/** Show `level` in the open „Przebieg” window with its button in the head. */
export function showFlowLevel(level: FlowLevel): void {
  click(buttonNamed(LEVEL_BUTTONS[level]));
}
/** The open „Przebieg” window back at rows at 100 %, for the tests after: the level and the zoom
 *  outlive a stage. */
export function resetFlowView(): void {
  unzoomFlow();
  showFlowLevel('compact');
}
/** The factor the open flow draws its board at. */
export function flowScale(): number {
  const transform = document.querySelector<HTMLElement>('.editor-flow__canvas')?.style.transform ?? '';
  const scale = /scale\(([\d.e-]+)\)/.exec(transform)?.[1];
  if (scale === undefined) throw new Error('the flow draws no board');
  return Number(scale);
}
/** Type `text` into the rule list's search. */
export function searchRules(text: string): void {
  const input = document.querySelector<HTMLInputElement>('.editor-rules__search input');
  if (input === null) throw new Error('no search field');
  input.value = text;
  input.dispatchEvent(new Event('input'));
}
export const rulesOf = (model: MapModel): Rule[] =>
  model.main.script.folders.flatMap((folder) => folder.rules);

/** The lists a skirmish shows in, a multiplayer one among them, which makes the game read its lobby. */
export const SKIRMISH_LISTS: readonly ListingType[] = ['userSinglePlayer', 'userMultiplayer'];

/** `model`'s map listed for multiplayer, as a skirmish of the editor is. */
export function listForMultiplayer(model: MapModel): void {
  model.setMeta({ ...model.meta, listing: { ...model.meta.listing, types: [...SKIRMISH_LISTS] } }, ['seats']);
}
