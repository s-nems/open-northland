import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { identityOffers } from '@open-northland/editor/objects';
import type { ObjectMeasure } from '@open-northland/editor/players';
import type { DecodedTerrain, LoweringRows, UnitId } from '@open-northland/map-format';
import { GROUND_FACT, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { afterEach, beforeEach, vi } from 'vitest';
import { editorDocument, openedFixture } from '../../../editor/test/fixtures/map.js';
import { JOB_OF, PEOPLE, PEOPLE_TABLE } from '../../../editor/test/fixtures/people.js';
import { playersScript } from '../../../editor/test/fixtures/players.js';
import type { ToastAction } from '../../src/controls/toast.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import type { StartGhost } from '../../src/marks/starts.js';
import type { BannerPick, MapPick } from '../../src/shell/map/armed.js';
import type { MapPlace } from '../../src/shell/map/show-on-map.js';
import type { PlayersMap } from '../../src/stages/players/context.js';
import { createPlayersStage, type PlayersStage } from '../../src/stages/players/stage.js';
import type { PlayerChoices } from '../../src/units/choices.js';
import { openList } from './dropdown.js';
import { type FakeMap, fakeMap, NO_CHOICES, SKIRMISH_LISTS, STORED_NAMES } from './rules-stage.js';

// The Gracze stage over a fixture map in jsdom: its words, model and history, and what it asked of the
// map and the toasts.

export const ROWS: LoweringRows = {
  tribes: [
    { typeId: 1, id: 'viking', kind: 'civilization' },
    { typeId: 2, id: 'frank', kind: 'civilization' },
  ],
};
/** The monster people of the fixture, which only the map's plan plays. */
export const MONSTER = 'weresnake';
const NAMES: Readonly<Record<string, string>> = {
  viking: 'Wiking',
  frank: 'Frank',
  [MONSTER]: 'Wężołak',
  woman: 'Kobieta',
  headquarters: 'Kwatera główna',
};
/** The headquarters every tribe of the fixture stands its start as: one node, walls and margin alike. */
export const HQ = 'hq';
/** A headquarters of the Franks, which a player of another tribe may hold as its start. */
export const FRANK_HQ = 'frank hq';
/** A vehicle's house of the fixture, which the game stands on the map as the vehicle. */
export const CART_HOUSE = 'cart';
/** The wood the fixture's headquarters holds, the one good it stores. */
export const HQ_WOOD_SLOT = 150;
/** The hit points every person of the fixture has without his own. */
const HUMAN_POOL = 5000;
const MONSTER_CHOICE = {
  species: MONSTER,
  tribe: MONSTER,
  job: 'soldier_unarmed',
  name: NAMES[MONSTER] ?? MONSTER,
};
/** The one person kind both peoples take up. */
const WOMEN = [{ slug: 'woman', name: 'Kobieta' }];
export const CHOICES: PlayerChoices = {
  tribes: ['viking', 'frank'].map((slug) => ({ slug, name: NAMES[slug] ?? slug })),
  isMonster: (tribe) => tribe === MONSTER,
  bansOf: () => ({ profession: [], houseType: [], good: [] }),
  tradesOf: (tribe) => (tribe === MONSTER ? [] : WOMEN),
  played: PEOPLE,
  jobOf: JOB_OF,
  buildingsOf: () => [],
  isHeadquarters: ({ houseType }) => houseType === HQ || houseType === FRANK_HQ,
  isVehicleHouse: ({ houseType }) => houseType === CART_HOUSE,
  houses: {
    headquarters: () => ({ houseType: HQ, set: 'viking' }),
    forTribe: (house) => house,
  },
  houseType: ({ houseType }) =>
    houseType === HQ || houseType === FRANK_HQ
      ? {
          building: 'headquarters',
          look: houseType === HQ ? 0 : 1,
          typeId: 1,
          tribe: houseType === HQ ? 1 : 2,
          record: houseType,
        }
      : undefined,
  houseTribe: ({ houseType }) => (houseType === HQ ? 'viking' : houseType === FRANK_HQ ? 'frank' : undefined),
  houseNation: ({ houseType }) =>
    houseType === HQ ? 'viking' : houseType === FRANK_HQ ? 'frank' : undefined,
  houseOfType: () => undefined,
  buildingSets: [],
  typesIn: () => [],
  setsWith: () => [],
  looksOf: () => [],
  houseIn: () => undefined,
  inSet: () => undefined,
  stockSlots: ({ houseType }) => (houseType === HQ ? new Map([['wood', HQ_WOOD_SLOT]]) : undefined),
  hitpoints: () => undefined,
  upgrades: () => false,
  unlimitedStock: () => false,
  footprint: (_house, at) => ({ kept: [at], walls: [at], grass: [] }),
  houseWater: () => null,
  // The headquarters employs three carriers; a carrier may take a home and a workplace, a woman a home.
  linkRules: {
    building: ({ houseType }) =>
      houseType === HQ ? { kind: 'work', posts: new Map([['carrier', 3]]) } : undefined,
    person: (job) => ({ home: job === 'carrier' || job === 'woman', work: job === 'carrier' }),
    jobOf: JOB_OF,
  },
  familyRules: {
    person: (job) => ({
      female: job === 'woman',
      grown: job !== 'child_male',
      fighter: job === 'soldier_unarmed',
    }),
    jobOf: JOB_OF,
  },
  people: WOMEN,
  heroesOf: () => [],
  offersOf: (tribe) => identityOffers(PEOPLE_TABLE, PEOPLE, tribe, []),
  lifeStages: [],
  monsters: [MONSTER_CHOICE],
  monsterPeoples: [MONSTER_CHOICE],
  wonders: [],
  body: { takes: () => true, pool: () => HUMAN_POOL },
  gatherGoods: (job) => (job === 'collector' ? [{ slug: 'wood', name: 'Drewno' }] : []),
  cargo: () => undefined,
  crewRules: { vehicle: () => undefined, jobOf: JOB_OF },
  experienceTracks: [{ slug: 'collector_wood', job: 'collector', jobName: 'Zbieracz', goods: ['Drewno'] }],
  isHero: () => false,
  goods: [{ slug: 'wood', name: 'Drewno' }],
  equipment: {
    held: () => [],
    holds: () => false,
    wearer: () => 'civilian',
    classWeapon: () => undefined,
  },
  name: (_, slug) => NAMES[slug],
  stance: (stance) => stance,
};
/** The fixture's world: a 200 x 200 lattice open everywhere, with nothing on it. */
const WORLD_NODES = 200;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
const HEXES: NodeFactsAnswer = {
  width: WORLD_NODES,
  height: WORLD_NODES,
  facts: new Uint8Array(WORLD_NODES * WORLD_NODES).fill(OPEN),
  taken: new Uint32Array(0),
  takerEntities: new Int32Array(0),
  takerLandscapes: new Int32Array(0),
  ground: new Uint8Array(WORLD_NODES * WORLD_NODES).fill(
    GROUND_FACT.walk | GROUND_FACT.build | GROUND_FACT.plant,
  ),
};

/** The fixture's ground joins no node to another: no walk leaves its start. */
const NO_EDGES = new Uint8Array(WORLD_NODES * WORLD_NODES);

/** The fixture's editor world as the view shows it, with what names its things and the edges its walks
 *  step along. */
export const WORLD: ReturnType<PlayersMap['world']> = {
  hexes: HEXES,
  groundEdges: NO_EDGES,
  snapshot: { tick: 0, entities: [], events: [] },
  hexNames: {
    thing: () => null,
    kind: () => 'other',
    graphic: () => null,
    ground: () => 'Łąka',
    material: () => 'meadow green',
    ownerColour: () => 'czerwony',
    unitName: (kind: string) => (kind === 'animal' ? 'Wilk' : null),
    label: () => null,
  },
};

export interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: PlayersStage;
  /** The toasts the stage showed, each with its actions' labels. */
  readonly toasts: { readonly text: string; readonly action: string | undefined }[];
  /** How many times the stage opened Reguły on the rules to fill in. */
  readonly unfilledOpened: { count: number };
  /** The units the stage selected in Obiekty, in order. */
  readonly unitsOpened: UnitId[];
  /** The map's picks the stage armed, the last one armed now while `armed` holds. */
  readonly picks: MapPick[];
  readonly armed: { current: BannerPick | null };
  readonly ghosts: (StartGhost | null)[];
  /** The nodes the stage brought into view, and those it centred the map on. */
  readonly revealed: { readonly hx: number; readonly hy: number }[];
  readonly centred: { readonly hx: number; readonly hy: number }[];
  /** Every reach, in hexes, the stage gave the map's start surroundings, in order. */
  readonly reaches: number[];
  /** Every place „Pokaż na mapie” moved the view to, in order, and the map of the computer plan. */
  readonly placesShown: MapPlace[];
  readonly planMap: FakeMap;
  /** The trails the stage left, each with its way back. */
  readonly trails: { readonly label: string; readonly back: { readonly label: string; run(): void } }[];
}

/** What a test may give the stage in place of the fixture's: the main map's terrain, and what its
 *  landscape objects are to „Porównanie startów”. */
export interface StageOptions {
  readonly terrain?: DecodedTerrain;
  readonly objectMeasure?: ObjectMeasure;
  /** Another stage's map and history, which the stage edits in place of the fixture's. */
  readonly on?: { readonly model: MapModel; readonly history: History };
  readonly openFlow?: (seat: number, opener: HTMLElement) => void;
}

export async function openPlayersStage(
  fields: Readonly<Record<string, unknown>>,
  kind: 'skirmish' | 'scenario',
  options: StageOptions = {},
): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { map } = openedFixture();
  const terrain = options.terrain ?? map.main.terrain;
  const editor = { ...editorDocument(), kind };
  const model =
    options.on?.model ??
    openMapModel({
      ...map,
      editor,
      // A skirmish lists for multiplayer, which makes the game read its lobby.
      meta: {
        ...map.meta,
        listing: {
          ...map.meta.listing,
          types: [...(kind === 'skirmish' ? SKIRMISH_LISTS : ['userSinglePlayer' as const])],
        },
      },
      main: { ...map.main, terrain, script: playersScript(fields) },
    });
  const history = options.on?.history ?? createHistory();
  const toasts: { text: string; action: string | undefined }[] = [];
  const unfilledOpened = { count: 0 };
  const unitsOpened: UnitId[] = [];
  const picks: MapPick[] = [];
  const armed: { current: BannerPick | null } = { current: null };
  const ghosts: (StartGhost | null)[] = [];
  const revealed: { hx: number; hy: number }[] = [];
  const centred: { hx: number; hy: number }[] = [];
  const reaches: number[] = [];
  const placesShown: MapPlace[] = [];
  const planMap = fakeMap();
  const trails: Opened['trails'][number][] = [];
  const onMap: PlayersMap = {
    arm(pick) {
      armed.current?.cancelled();
      // The stage arms the map with banner picks alone.
      armed.current = pick.tool === true ? null : pick;
      picks.push(pick);
    },
    cancel() {
      const ending = armed.current;
      armed.current = null;
      ending?.cancelled();
    },
    world: () => WORLD,
    starts: () => {},
    ghost: (ghost) => ghosts.push(ghost),
    units: { hover: () => {}, hold: () => {}, frame: () => {}, heldAt: () => 0, dispose: () => {} },
    ownerColour: () => 0xff0000,
  };
  const stage = createPlayersStage({
    words,
    model,
    scope: model.main,
    history,
    choices: CHOICES,
    toast(text, actions) {
      const listed = actions === undefined ? [] : 'run' in actions ? [actions] : actions;
      toasts.push({
        text,
        action: listed.length === 0 ? undefined : listed.map((each) => each.label).join(' · '),
      });
      toastActions = listed;
    },
    openUnfilled: () => {
      unfilledOpened.count += 1;
    },
    openUnit: (id) => unitsOpened.push(id),
    openEnding: () => {},
    openRule: () => {},
    centreOn: (hx, hy) => centred.push({ hx, hy }),
    startsReach: (hexes) => reaches.push(hexes),
    showPlace: (place) => placesShown.push(place),
    reveal: (hx, hy) => revealed.push({ hx, hy }),
    undo: () => history.undo(),
    map: onMap,
    scale: () => 1,
    goodIcons: () => {},
    ruleContent: STORED_NAMES,
    ruleChoices: NO_CHOICES,
    planMap,
    planTasks: () => {},
    objectMeasure: options.objectMeasure ?? (() => undefined),
    frame: () => document.body,
    trail: (label, back) => trails.push({ label, back }),
    openFlow: options.openFlow ?? (() => {}),
  });
  document.body.append(stage.element);
  // Shown, as the shell opens it.
  stage.opened();
  return {
    words,
    model,
    history,
    stage,
    toasts,
    unfilledOpened,
    unitsOpened,
    picks,
    armed,
    ghosts,
    revealed,
    centred,
    reaches,
    placesShown,
    planMap,
    trails,
  };
}

/** The actions of the last toast. */
let toastActions: readonly ToastAction[] = [];
export const lastToastActions = (): readonly ToastAction[] => toastActions;
export const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
export const control = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`);
/** Opens the dropdown `key` and picks its choice whose label starts with `label`. */
export function pick(key: string, label: string): void {
  openList(control(key));
  const option = [
    ...document.querySelectorAll(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`),
  ].find((node) => node.textContent?.startsWith(label));
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  click(option);
}
export const shown = (key: string) => control(key)?.textContent;
/** What the list says under the name of player `seat`: its tribe, who plays it and its team. */
export const seatFacts = (seat: number) =>
  document.querySelector(`.editor-seat[data-seat="${seat}"] .editor-seat__facts`)?.textContent;
/** Selects player `seat` in the list, so the right column shows its detail. */
export function selectSeat(seat: number): void {
  click(control(`seat.${seat}.number`) as Element);
}
/** The tabs of a player's detail, in their order. */
export const DETAIL_TAB = { seat: 0, start: 1, computer: 2, conditions: 3, tasks: 4 } as const;
/** Opens tab `at` of the shown player's detail. */
export function openDetailTab(at: number): void {
  click(document.querySelectorAll('.editor-players__detail .on-tab')[at] as Element);
}
/** Selects „Cała mapa” in the list. */
export function selectWholeMap(): void {
  click(control('roster.map') as Element);
}
/** The model's documents are drawn after the step, in a microtask. */
export const drawn = () => Promise.resolve();
/** A plain press on the map, without Alt. */
export const PRESS = { alt: false, clientX: 0, clientY: 0 };

/** The page parts jsdom lacks and a clean page after each test of the stage. */
export function usePlayersStageDom(): void {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
    // jsdom has no modal dialogs: the asking dialogs open and close as the browser's do.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });
}
