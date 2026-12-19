import {
  BUTTON_ICONS,
  CHEST_TYPES,
  type ChestTypeName,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  MISSION_SPAWN_HUMANS,
  MISSION_TRIBUTE_GOODS,
  nameOfChestType,
  type Seat,
  Stance,
  type SubMapId,
} from '@open-northland/data';
import { type EditorTerrain, type MapContent, scopeOf } from '@open-northland/editor/model';
import {
  attackWaves,
  attitudeChange,
  buttonReward,
  chestReward,
  defeatOnDeath,
  EMPTY_CHEST,
  type FolderChoice,
  followUp,
  MAX_WAVES,
  MIN_WAVE_SECONDS,
  meeting,
  NEW_BUTTON_ICON,
  NO_OUTCOME,
  objective,
  openingBriefing,
  type PriceGood,
  type RecipeEdit,
  reinforcements,
  type Troop,
  takeOver,
  tributeReward,
  victory,
  weatherChange,
} from '@open-northland/editor/rules';
import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { objectAt } from '../../terrain/index.js';
import { problem } from '../problems.js';
import {
  boolean,
  content,
  type Fields,
  integer,
  listOf,
  node,
  objectOf,
  oneOf,
  reader,
  seat,
  seatTribe,
  text,
} from './read.js';
import {
  ask,
  count,
  group,
  headquarters,
  light,
  outcome,
  page,
  place,
  reward,
  seconds,
  sky,
  taken,
  trigger,
  troop,
} from './shapes.js';

/** The op word of a recipe op, which `apply_edits` expands into plain ops before it plans the batch. */
export const RECIPE_OP = 'recipe';

/** The shapes recipe parameters share, which the catalogue explains once per answer. */
export type RecipeType =
  | 'text'
  | 'place'
  | 'group'
  | 'page'
  | 'trigger'
  | 'reward'
  | 'outcome'
  | 'ask'
  | 'troop'
  | 'taken'
  | 'sky';

/** A recipe run on the stub map: the editor's function with the values read, writing into `folder`. */
export type RecipeRun = (map: MapContent, subMap: SubMapId | null, folder: FolderChoice) => RecipeEdit;

/** The labels a recipe writes on what it makes, by the editor's names for them. */
export type Labels = Readonly<Record<string, string>>;

export interface RecipeDef {
  readonly purpose: string;
  /** When the recipe beats writing the same rules op by op. */
  readonly prefer: string;
  /** What the recipe does not do, as its editor function writes it. */
  readonly limits: readonly string[];
  /** Each parameter and what it takes; a "?" ends the name of one that may be left out. */
  readonly params: Readonly<Record<string, string>>;
  readonly types: readonly RecipeType[];
  /** The new folder's name where the op names none. */
  readonly folder: string;
  readonly labels: Labels;
  /** The params of the catalogue's example op. */
  readonly example: Readonly<Record<string, unknown>>;
  read(fields: Fields, labels: Labels): RecipeRun | undefined;
}

/** A parameter's key as `objectOf` reads it, without the "?" of an optional one. */
export const paramKey = (param: string): string => param.replace(/\?$/, '');

const NO_AFTER = { next: null, page: null } as const;
/** The params of defeatOnDeath that name the group whose loss loses the match, one of which is given. */
const LOST_PARAMS = ['hero', 'buildings', 'headquarters'] as const;

/** Refuses `key` of the params as the same seat as `other`. */
function sameSeat(fields: Fields, key: string, a: Seat, b: Seat, what: string): boolean {
  if (a !== b) return false;
  fields.context.problems.push(problem([...fields.path, key], 'invalidValue', `got ${b} twice. ${what}`));
  return true;
}

/** The tribe given, else the seat's. */
function tribeFor(fields: Fields, player: Seat | undefined): string | undefined {
  const given = fields.maybe('tribe', content('tribe'), null);
  if (given !== null || player === undefined) return given ?? undefined;
  return seatTribe(fields.context, player);
}

/** Troops of at most `most` men in all. */
function troopsOf(fields: Fields, most: number): readonly Troop[] | undefined {
  const troops = fields.need('troops', listOf(troop, 1, MAX_LIST_ENTRIES));
  if (troops === undefined) return undefined;
  const men = troops.reduce((sum, each) => sum + each.amount, 0);
  if (men <= most) return troops;
  const message = `got ${men} men in all. A wave or a landing brings at most ${most}.`;
  fields.context.problems.push(problem([...fields.path, 'troops'], 'invalidValue', message));
  return undefined;
}

const priceGood = reader<PriceGood>('{"good", "amount"}', (raw, path, context) =>
  objectOf(raw, path, context, ['good', 'amount'], (fields) => {
    const good = fields.need('good', content('good'));
    const amount = fields.need('amount', count);
    return good === undefined || amount === undefined ? undefined : { good, amount };
  }),
);

/** `goods` where each good stands once, else a problem at `key` that ends with `once`. */
function eachGoodOnce(
  fields: Fields,
  key: string,
  goods: readonly PriceGood[],
  once: string,
): readonly PriceGood[] | undefined {
  if (new Set(goods.map((each) => each.good)).size === goods.length) return goods;
  fields.context.problems.push(problem([...fields.path, key], 'invalidValue', `names a good twice. ${once}`));
  return undefined;
}

/** A tribute's price: 1 to the game's number of goods, each good once. */
function priceOf(fields: Fields): readonly PriceGood[] | undefined {
  const price = fields.need('price', listOf(priceGood, 1, MISSION_TRIBUTE_GOODS));
  return price === undefined
    ? undefined
    : eachGoodOnce(fields, 'price', price, 'A tribute asks for each good once.');
}

/** What a press of a button costs: none, or 1 to the goods a button asks, each good once. */
function costOf(fields: Fields): readonly PriceGood[] | undefined {
  const cost = fields.maybe('cost', listOf(priceGood, 1, MISSION_BUTTON_MAX_COST_GOODS), []);
  return cost === undefined
    ? undefined
    : eachGoodOnce(fields, 'cost', cost, 'A button costs each good once.');
}

const TRIBUTE_PARAMS = {
  text: 'text, what the tribute says',
  price: `[{"good", "amount"}, ...], 1 to ${MISSION_TRIBUTE_GOODS} goods, each once`,
  reward: 'reward',
  'repeat?': 'true|false = false, opens again after each payment',
} as const;

const PAGE_AFTER = 'page, shown after';

const RECIPES = {
  openingBriefing: {
    purpose: 'The player starts with a briefing page and the main objective in the mission book.',
    prefer: 'Prefer it for the start of a mission: it shows the page at once and lists the objective.',
    limits: ['It shows one page; more pages need showPage lines of their own.'],
    params: {
      page: 'page, shown at the start',
      'objective?': 'text, the main objective, listed until the match is won; none where left out',
      'after?': '{reveal?, next?}: the area revealed at the start, the first objective switched on',
    },
    types: ['page', 'text', 'outcome', 'place'],
    folder: 'Opening',
    labels: { rule: 'Opening', page: 'Opening' },
    example: {
      page: { title: { eng: 'The raid' }, body: { eng: 'Take the beach before the Franks come.' } },
      objective: { eng: 'Take the beach' },
    },
    read(fields, labels) {
      const shown = fields.need('page', page);
      const goal = fields.maybe('objective', text, '');
      const after = fields.maybe('after', outcome(['reveal', 'next'], { area: labels.rule ?? '' }), {
        reveal: null,
        next: null,
      });
      if (shown === undefined || goal === undefined || after === undefined) return undefined;
      return (map, subMap, folder) =>
        openingBriefing(map, subMap, { page: shown, objective: goal, after }, named(labels, folder));
    },
  },
  objective: {
    purpose:
      'An objective to meet: bring goods, build, grow, reach, pay, defeat or meet; then a reward and what follows.',
    prefer:
      'Prefer it over plain ops for any objective with a reward: it writes the condition, the reward lines and the mission-book text together.',
    limits: ['One ask per objective; an objective of two asks is two recipes, or plain conditions.'],
    params: {
      player: 'seat, who must meet it',
      'text?': 'text, the objective in the mission book; none listed where left out',
      'active?': 'true|false = true; false waits until another rule switches it on (a "next")',
      ask: 'ask, what it asks',
      'reward?': 'reward, what the player gets once it is met',
      'after?': '{next?, page?}',
    },
    types: ['text', 'ask', 'reward', 'outcome', 'place', 'group', 'page'],
    folder: 'Objective',
    labels: { rule: 'Objective', page: 'Objective met' },
    example: {
      player: 0,
      text: { eng: 'Bring 20 wood to the camp' },
      ask: { kind: 'goods', good: 'wood', amount: 20, area: { node: '4,2', range: 3, label: 'Camp' } },
      reward: { kind: 'units', job: 'carrier', amount: 3, point: { node: '2,2', label: 'Gate' } },
    },
    read(fields, labels) {
      const player = fields.need('player', seat);
      const goal = fields.maybe('text', text, '');
      const active = fields.maybe('active', boolean, true);
      const asked = fields.need('ask', ask({ area: labels.rule ?? '', group: labels.rule ?? '' }));
      const given =
        player === undefined
          ? undefined
          : fields.maybe(
              'reward',
              reward(player, { point: labels.rule ?? '', area: labels.rule ?? '' }),
              null,
            );
      const after = fields.maybe('after', outcome(['next', 'page'], { area: labels.rule ?? '' }), NO_AFTER);
      if (player === undefined || goal === undefined || active === undefined || asked === undefined)
        return undefined;
      if (given === undefined || after === undefined) return undefined;
      return (map, subMap, folder) =>
        objective(
          map,
          subMap,
          { player, text: goal, active, ask: asked, reward: given, after },
          named(labels, folder),
          fields.context.batch.ports.content.people,
        );
    },
  },
  victory: {
    purpose: 'A player wins once the trigger holds.',
    prefer: 'Prefer it for a scripted win: it ends the match for the winner and switches the rules off.',
    limits: ["It writes no ending: the map's ending stays as the ending op set it."],
    params: { winner: 'seat', trigger: 'trigger', 'page?': 'page, shown before the win' },
    types: ['trigger', 'page', 'place', 'group'],
    folder: 'Victory',
    labels: { rule: 'Victory', page: 'Victory' },
    example: { winner: 0, trigger: { kind: 'defeated', player: 1 } },
    read(fields, labels) {
      const winner = fields.need('winner', seat);
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const shown = fields.maybe('page', page, null);
      if (winner === undefined || when === undefined || shown === undefined) return undefined;
      return (map, subMap, folder) =>
        victory(map, subMap, { winner, trigger: when, page: shown }, named(labels, folder));
    },
  },
  followUp: {
    purpose:
      'Once the trigger holds (a time, a player out, a group dead and more): a page, a revealed area or the next objective.',
    prefer: 'Prefer it to chain objectives or story pages on a trigger.',
    limits: [],
    params: { trigger: 'trigger', after: '{reveal?, next?, page?}, at least one given' },
    types: ['trigger', 'outcome', 'place', 'group', 'page'],
    folder: 'Follow-up',
    labels: { rule: 'Follow-up', page: 'Follow-up' },
    example: {
      trigger: { kind: 'time', seconds: 600 },
      after: { page: { title: { eng: 'Winter' }, body: { eng: 'The snow is coming.' } } },
    },
    read(fields, labels) {
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const after = fields.need('after', outcome(['reveal', 'next', 'page'], { area: labels.rule ?? '' }));
      if (when === undefined || after === undefined) return undefined;
      if (after.reveal === null && after.next === null && after.page === null) {
        const message = 'gives none of reveal, next and page. A follow-up does at least one of them.';
        fields.context.problems.push(problem([...fields.path, 'after'], 'missingField', message));
        return undefined;
      }
      return (map, subMap, folder) => followUp(map, subMap, { trigger: when, after }, named(labels, folder));
    },
  },
  defeatOnDeath: {
    purpose:
      'A player loses once a story character dies, or once a group of buildings, such as its headquarters, is gone.',
    prefer:
      'Prefer it for a hero whose death loses the mission, and for "this player loses when its headquarters falls".',
    limits: [
      'Give one of hero, buildings and headquarters; the player loses once all of that group is gone.',
      'headquarters n puts every headquarters of seat n into a new group of buildings, or takes the group they stand in when it holds them all and nothing else.',
    ],
    params: {
      'hero?': 'group of people, the character',
      'buildings?': 'group of buildings',
      'headquarters?': 'seat, whose headquarters is the group',
      loser: 'seat',
      'page?': 'page, shown before the defeat',
    },
    types: ['group', 'page'],
    folder: 'Defeat',
    labels: { rule: 'Defeat', page: 'Defeat' },
    example: { headquarters: 1, loser: 1 },
    read(fields, labels) {
      const label = labels.rule ?? '';
      const hero = fields.maybe('hero', group('people', label), null);
      const buildings = fields.maybe('buildings', group('buildings', label), null);
      const seatHeadquarters = fields.maybe('headquarters', headquarters(label), null);
      const loser = fields.need('loser', seat);
      const shown = fields.maybe('page', page, null);
      const given = [hero, buildings, seatHeadquarters].filter((value) => value !== null);
      if (given.length !== 1) {
        const got = given.length === 0 ? 'none of them' : `${given.length} of them`;
        const message = `got ${got}. Give exactly one of ${LOST_PARAMS.join(', ')}: the group whose loss loses the match.`;
        fields.context.problems.push(problem(fields.path, 'invalidValue', message));
        return undefined;
      }
      const [chosen] = given;
      if (chosen === undefined || loser === undefined || shown === undefined) return undefined;
      const lost = hero === null ? 'buildings' : 'people';
      return (map, subMap, folder) =>
        defeatOnDeath(map, subMap, { hero: chosen, lost, loser, page: shown }, named(labels, folder));
    },
  },
  reinforcements: {
    purpose: 'A player gets troops during the match, by land.',
    prefer:
      'Prefer it to send troops once: it spawns every troop at the point and moves the camera if asked.',
    limits: ['By land only: the op writes no ship, whose seats the server does not read.'],
    params: {
      player: 'seat',
      'tribe?': "tribe = the seat's own",
      troops: `troop list, at most ${MISSION_SPAWN_HUMANS} men in all`,
      arrival: 'place (point), where the men appear',
      trigger: 'trigger',
      'camera?': 'true|false = false, the camera moves to the arrival point',
      'page?': PAGE_AFTER,
    },
    types: ['troop', 'trigger', 'place', 'page', 'group'],
    folder: 'Reinforcements',
    labels: { rule: 'Reinforcements', page: 'Reinforcements' },
    example: {
      player: 0,
      troops: [{ job: 'soldier_spear_wooden', amount: 5 }],
      arrival: { node: '2,2', label: 'Landing' },
      trigger: { kind: 'time', seconds: 900 },
      camera: true,
    },
    read(fields, labels) {
      const player = fields.need('player', seat);
      const tribe = tribeFor(fields, player);
      const troops = troopsOf(fields, MISSION_SPAWN_HUMANS);
      const arrival = fields.need('arrival', place('point', labels.rule ?? ''));
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const camera = fields.maybe('camera', boolean, false);
      const shown = fields.maybe('page', page, null);
      if (player === undefined || tribe === undefined || troops === undefined) return undefined;
      if (arrival === undefined || when === undefined || camera === undefined || shown === undefined)
        return undefined;
      const values = { player, tribe, troops, arrival, ship: null, trigger: when, camera, page: shown };
      return (map, subMap, folder) =>
        // By land the recipe names no ship, nor its men, landing or arrival rules.
        reinforcements(
          map,
          subMap,
          values,
          {
            ...named(labels, folder),
            men: '',
            ship: '',
            ashore: '',
            arrived: '',
            landing: '',
          },
          fields.context.batch.ports.content.people,
        );
    },
  },
  takeOver: {
    purpose:
      'A player takes over another seat whole, what it has in an area, a group of people or its vehicles.',
    prefer: 'Prefer it for a village that joins the player.',
    limits: [],
    params: {
      taken: 'taken, what changes hands',
      player: 'seat, who takes it over',
      trigger: 'trigger',
      'after?': '{next?, page?}',
    },
    types: ['taken', 'trigger', 'outcome', 'place', 'group', 'page'],
    folder: 'Takeover',
    labels: { rule: 'Takeover', page: 'Takeover' },
    example: { taken: { kind: 'all', village: 1 }, player: 0, trigger: { kind: 'met', player: 0, other: 1 } },
    read(fields, labels) {
      const what = fields.need('taken', taken(placeNames(labels)));
      const player = fields.need('player', seat);
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const after = fields.maybe('after', outcome(['next', 'page'], { area: labels.rule ?? '' }), NO_AFTER);
      if (what === undefined || player === undefined || when === undefined || after === undefined)
        return undefined;
      if ((what.kind === 'all' || what.kind === 'area') && what.village === player) {
        const message = `got seat ${player} as both. A village joins another seat.`;
        fields.context.problems.push(problem([...fields.path, 'player'], 'invalidValue', message));
        return undefined;
      }
      return (map, subMap, folder) =>
        takeOver(map, subMap, { taken: what, player, trigger: when, after }, named(labels, folder));
    },
  },
  attackWaves: {
    purpose:
      'A seat gets troops at set times or after each wave died, and sends them out or keeps them where they appear.',
    prefer: 'Prefer it for repeated attacks: one rule per wave, each switching on the next, already paced.',
    limits: [
      'Every wave brings the same troops; waves that grow are recipes of their own or plain rules.',
      'A troop with arming joins a group of its own, made by the recipe; the others join group.',
    ],
    params: {
      attacker: 'seat',
      'tribe?': "tribe = the attacker's own",
      troops: `troop list, at most ${MISSION_SPAWN_HUMANS} men a wave`,
      spawn: 'place (point), where each wave appears',
      'target?': 'place (point), where it marches; it stays where it appears where left out',
      'route?': 'place (route), walked to its end in place of a march to target; never both',
      'group?': 'group of people the wave joins = a new one',
      first: 'seconds, when the first wave comes',
      pace: '"time"|"died": the next wave comes every interval, or once the wave before is dead',
      'interval?': `seconds between waves on "time", at least ${MIN_WAVE_SECONDS}`,
      waves: `1 to ${MAX_WAVES}, or "endless"`,
    },
    types: ['troop', 'place', 'group'],
    folder: 'Attack waves',
    labels: {
      wave: 'Wave',
      first: 'First wave',
      numbered: 'Wave {n}',
      armed: 'Armed {job}',
      group: 'Attackers',
    },
    example: {
      attacker: 1,
      troops: [{ job: 'soldier_spear_wooden', amount: 4 }],
      spawn: { node: '4,2', label: 'Raid camp' },
      target: 'p1',
      first: 1200,
      pace: 'time',
      interval: 900,
      waves: 3,
    },
    read(fields, labels) {
      const attacker = fields.need('attacker', seat);
      const tribe = tribeFor(fields, attacker);
      const troops = troopsOf(fields, MISSION_SPAWN_HUMANS);
      const spawn = fields.need('spawn', place('point', labels.wave ?? ''));
      const target = fields.maybe('target', place('point', labels.wave ?? ''), null);
      const route = fields.maybe('route', place('route', labels.wave ?? ''), null);
      const joins = fields.maybe('group', group('people', labels.group ?? ''), null);
      const first = fields.need('first', seconds);
      const pace = fields.need('pace', oneOf(['time', 'died'] as const));
      const interval = fields.maybe(
        'interval',
        integer(MIN_WAVE_SECONDS),
        pace === 'died' ? MIN_WAVE_SECONDS : null,
      );
      const waves = fields.need('waves', waveCount);
      if (interval === null) {
        const message = `interval is needed on "time": seconds between waves, at least ${MIN_WAVE_SECONDS}.`;
        fields.context.problems.push(problem([...fields.path, 'interval'], 'missingField', message));
        return undefined;
      }
      if (target !== null && target !== undefined && route !== null && route !== undefined) {
        const message = 'A wave marches to target or along route: leave one of them out.';
        fields.context.problems.push(problem([...fields.path, 'route'], 'invalidValue', message));
        return undefined;
      }
      if (attacker === undefined || tribe === undefined || troops === undefined) return undefined;
      if (spawn === undefined || target === undefined || joins === undefined || first === undefined)
        return undefined;
      if (route === undefined) return undefined;
      if (pace === undefined || interval === undefined || waves === undefined) return undefined;
      const values = {
        attacker,
        tribe,
        troops,
        spawn,
        target,
        ...(route === null ? {} : { route }),
        group: joins ?? { label: labels.group ?? '', members: [] },
        first,
        pace,
        interval,
        waves,
      };
      const numbered = labels.numbered ?? '';
      const armed = labels.armed ?? '';
      return (map, subMap, folder) =>
        attackWaves(
          map,
          subMap,
          values,
          {
            folder,
            wave: labels.wave ?? '',
            first: labels.first ?? '',
            numbered: (n) => numbered.replace('{n}', String(n)),
            armed: (job) => armed.replace('{job}', job),
          },
          fields.context.batch.ports.content.people,
        );
    },
  },
  tributeReward: {
    purpose: 'A player pays a tribute and gets a reward for it.',
    prefer:
      'Prefer it to any tribute: it opens it with its whole price at once and gives the reward once paid.',
    limits: [],
    params: {
      buyer: 'seat, who pays',
      seller: 'seat, in whose row of the diplomacy window it stands',
      ...TRIBUTE_PARAMS,
      trigger: 'trigger, when it opens',
    },
    types: ['text', 'reward', 'trigger', 'place', 'group'],
    folder: 'Tribute',
    labels: { opening: 'Tribute offered', paid: 'Tribute paid', tribute: 'Tribute' },
    example: {
      buyer: 0,
      seller: 1,
      text: { eng: 'Pay for safe passage' },
      price: [{ good: 'wood', amount: 30 }],
      reward: { kind: 'attitude', other: 1, stance: 'friend' },
      trigger: { kind: 'met', player: 0, other: 1 },
    },
    read(fields, labels) {
      const buyer = fields.need('buyer', seat);
      const seller = fields.need('seller', seat);
      const said = fields.need('text', text);
      const price = priceOf(fields);
      const given =
        buyer === undefined ? undefined : fields.need('reward', reward(buyer, placeNamesOf(labels.tribute)));
      const repeat = fields.maybe('repeat', boolean, false);
      const when = fields.need('trigger', trigger(placeNamesOf(labels.tribute)));
      if (buyer === undefined || seller === undefined || said === undefined) return undefined;
      if (price === undefined || given === undefined || repeat === undefined || when === undefined)
        return undefined;
      if (sameSeat(fields, 'seller', buyer, seller, 'A tribute is paid to another seat.')) return undefined;
      const values = { buyer, seller, text: said, price, reward: given, repeat, trigger: when };
      return (map, subMap, folder) =>
        tributeReward(
          map,
          subMap,
          values,
          {
            folder,
            opening: labels.opening ?? '',
            paid: labels.paid ?? '',
            tribute: labels.tribute ?? '',
          },
          fields.context.batch.ports.content.people,
        );
    },
  },
  buttonReward: {
    purpose: 'A player presses a button of the map and gets a reward for it.',
    prefer:
      'Prefer it to a button and its rules op by op: it shows a new button once the trigger holds and rewards its press.',
    limits: ['It makes a new button; a buttonPressed rule rewards a button the map holds.'],
    params: {
      player: 'seat, who gets the button, presses it and gets the reward',
      text: 'text, its caption',
      'hint?': 'text, the longer text its hover shows',
      'icon?': `one of ${BUTTON_ICONS.join(', ')}; ${NEW_BUTTON_ICON} where left out`,
      'pinned?': "true: it also stands on the main screen's shortcut row",
      reward: 'reward, what a press gives the player',
      'repeat?':
        'true: every press gives the reward and the button stays; false, the default: one press, then the button goes',
      'cooldownSeconds?': `1..${MISSION_BUTTON_MAX_COOLDOWN_SECONDS}, the seconds between two presses of a button that repeats`,
      'cost?': `[{"good", "amount"}, ...], 1 to ${MISSION_BUTTON_MAX_COST_GOODS} goods, each once, that a press takes from the player's houses; free where left out`,
      trigger: 'trigger, when it appears',
    },
    types: ['text', 'reward', 'trigger', 'place', 'group'],
    folder: 'Button',
    labels: { opening: 'Button shown', pressed: 'Button pressed' },
    example: {
      player: 0,
      text: { eng: 'Call for help' },
      icon: 'horn',
      reward: { kind: 'goods', good: 'wood', amount: 20 },
      repeat: true,
      cooldownSeconds: 120,
      trigger: { kind: 'start' },
    },
    read(fields, labels) {
      const player = fields.need('player', seat);
      const caption = fields.need('text', text);
      const hint = fields.maybe('hint', text, null);
      const icon = fields.maybe('icon', oneOf(BUTTON_ICONS), NEW_BUTTON_ICON);
      const pinned = fields.maybe('pinned', boolean, false);
      const given =
        player === undefined
          ? undefined
          : fields.need('reward', reward(player, placeNamesOf(labels.opening)));
      const repeat = fields.maybe('repeat', boolean, false);
      const cooldown = fields.maybe('cooldownSeconds', integer(1, MISSION_BUTTON_MAX_COOLDOWN_SECONDS), null);
      const cost = costOf(fields);
      const when = fields.need('trigger', trigger(placeNamesOf(labels.opening)));
      if (player === undefined || caption === undefined || hint === undefined || icon === undefined)
        return undefined;
      if (pinned === undefined || given === undefined || repeat === undefined || cooldown === undefined)
        return undefined;
      if (cost === undefined || when === undefined) return undefined;
      if (!repeat && cooldown !== null) {
        const message = `got ${cooldown}. A button that gives once waits for no next press: write repeat true.`;
        fields.context.problems.push(problem([...fields.path, 'cooldownSeconds'], 'invalidValue', message));
        return undefined;
      }
      const values = {
        player,
        text: caption,
        ...(hint === null ? {} : { hint }),
        icon,
        pinned,
        reward: given,
        repeat,
        cooldownSeconds: cooldown,
        cost,
        trigger: when,
      };
      return (map, subMap, folder) =>
        buttonReward(
          map,
          subMap,
          values,
          { folder, opening: labels.opening ?? '', pressed: labels.pressed ?? '' },
          fields.context.batch.ports.content.people,
        );
    },
  },
  meeting: {
    purpose: 'Once two players meet: a page, a revealed area, the next objective and perhaps a tribute.',
    prefer:
      'Prefer it for a first contact; with tribute it also opens a tribute the player pays the one met.',
    limits: [],
    params: {
      player: 'seat',
      other: 'seat, the one met',
      'after?': '{reveal?, next?, page?}',
      'tribute?': `{${Object.keys(TRIBUTE_PARAMS).join(', ')}}, a tribute the player pays the one met`,
    },
    types: ['text', 'outcome', 'reward', 'place', 'page'],
    folder: 'Meeting',
    labels: { rule: 'Meeting', page: 'Meeting', paid: 'Tribute paid', tribute: 'Tribute' },
    example: {
      player: 0,
      other: 2,
      after: { page: { title: { eng: 'Strangers' }, body: { eng: 'The Franks watch you from the hills.' } } },
    },
    read(fields, labels) {
      const player = fields.need('player', seat);
      const other = fields.need('other', seat);
      const after = fields.maybe(
        'after',
        outcome(['reveal', 'next', 'page'], { area: labels.rule ?? '' }),
        NO_OUTCOME,
      );
      const offer =
        player === undefined
          ? undefined
          : fields.maybe(
              'tribute',
              reader('a tribute', (raw, path, context) =>
                objectOf(raw, path, context, Object.keys(TRIBUTE_PARAMS).map(paramKey), (own) => {
                  const said = own.need('text', text);
                  const price = priceOf(own);
                  const given = own.need('reward', reward(player, placeNamesOf(labels.tribute)));
                  const repeat = own.maybe('repeat', boolean, false);
                  if (
                    said === undefined ||
                    price === undefined ||
                    given === undefined ||
                    repeat === undefined
                  )
                    return undefined;
                  return { text: said, price, reward: given, repeat };
                }),
              ),
              null,
            );
      if (player === undefined || other === undefined || after === undefined || offer === undefined)
        return undefined;
      if (sameSeat(fields, 'other', player, other, 'A meeting names two seats.')) return undefined;
      return (map, subMap, folder) =>
        meeting(
          map,
          subMap,
          { player, other, after, tribute: offer },
          {
            ...named(labels, folder),
            paid: labels.paid ?? '',
            tribute: labels.tribute ?? '',
          },
          fields.context.batch.ports.content.people,
        );
    },
  },
  attitudeChange: {
    purpose: 'Two players change their attitude toward each other, both ways.',
    prefer: 'Prefer it over two setStance lines: it writes both ways and can lock them.',
    limits: [],
    params: {
      player: 'seat',
      other: 'seat',
      stance: Stance.options.map((each) => `"${each}"`).join('|'),
      trigger: 'trigger',
      'lock?': 'true|false = false, they can change it no more afterwards',
      'page?': PAGE_AFTER,
    },
    types: ['trigger', 'page', 'place', 'group'],
    folder: 'Attitude',
    labels: { rule: 'Attitude', page: 'Attitude' },
    example: { player: 1, other: 0, stance: 'enemy', trigger: { kind: 'time', seconds: 1800 }, lock: true },
    read(fields, labels) {
      const player = fields.need('player', seat);
      const other = fields.need('other', seat);
      const stance = fields.need('stance', oneOf(Stance.options));
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const lock = fields.maybe('lock', boolean, false);
      const shown = fields.maybe('page', page, null);
      if (player === undefined || other === undefined || stance === undefined) return undefined;
      if (when === undefined || lock === undefined || shown === undefined) return undefined;
      if (sameSeat(fields, 'other', player, other, 'An attitude names two seats.')) return undefined;
      return (map, subMap, folder) =>
        attitudeChange(
          map,
          subMap,
          { player, other, stance, trigger: when, lock, page: shown },
          named(labels, folder),
        );
    },
  },
  weatherChange: {
    purpose: 'Rain, snow or another light over the map, for good or for a while.',
    prefer: 'Prefer it for weather: it makes the places that cover the whole map, or reuses them.',
    limits: ['The light changes over the whole map only.'],
    params: {
      'sky?': 'sky; the weather stays where left out',
      'where?': 'place (square) or "wholeMap" = "wholeMap", where the sky changes',
      'light?': 'light; the light stays where left out',
      trigger: 'trigger',
      'seconds?': 'seconds it lasts before it clears; for good where left out',
    },
    types: ['sky', 'trigger', 'place', 'group'],
    folder: 'Weather',
    labels: { rule: 'Weather', back: 'Weather clears', wholeMap: 'Whole map' },
    example: {
      sky: { kind: 'snow', density: 6000 },
      light: 'night',
      trigger: { kind: 'time', seconds: 1200 },
      seconds: 300,
    },
    read(fields, labels) {
      const weather = fields.maybe('sky', sky, null);
      const where = fields.maybe(
        'where',
        reader('a square, or "wholeMap"', (raw, path, context) =>
          raw === 'wholeMap'
            ? ('wholeMap' as const)
            : place('square', labels.rule ?? '').read(raw, path, context),
        ),
        'wholeMap' as const,
      );
      const mood = fields.maybe('light', light, null);
      const when = fields.need('trigger', trigger(placeNames(labels)));
      const lasts = fields.maybe('seconds', integer(1), null);
      if (weather === undefined || where === undefined || mood === undefined || when === undefined)
        return undefined;
      if (lasts === undefined) return undefined;
      if (weather === null && mood === null) {
        const message = 'gives neither sky nor light. A weather change changes one of them or both.';
        fields.context.problems.push(problem([...fields.path, 'sky'], 'missingField', message));
        return undefined;
      }
      const values = { sky: weather, where, light: mood, trigger: when, seconds: lasts };
      return (map, subMap, folder) =>
        weatherChange(map, subMap, values, {
          folder,
          rule: labels.rule ?? '',
          back: labels.back ?? '',
          wholeMap: labels.wholeMap ?? '',
        });
    },
  },
  chestReward: {
    purpose: 'Opening a chest that stands empty on the map gives the reward chosen.',
    prefer:
      'Prefer it for a chest of your own reward: it watches the chest and gives the reward to whoever opens it.',
    limits: [
      'It lays no chest: at names a node where a chest of contents "empty" or "nothing" stands already (read_terrain shows its object and contents), as laying one writes the terrain. A rule lays one during play with placeChest; this rule then holds as soon as no chest is there.',
    ],
    params: {
      at: 'node "hx,hy" of an empty chest',
      player: 'seat, who gets the reward',
      'reward?': 'reward',
      'after?': '{next?, page?}',
    },
    types: ['reward', 'outcome', 'place', 'page'],
    folder: 'Chest',
    labels: { rule: 'Chest', page: 'Chest', place: 'Chest' },
    example: { at: '4,2', player: 0, reward: { kind: 'goods', good: 'wood', amount: 50 } },
    read(fields, labels) {
      const at = fields.need('at', node);
      const player = fields.need('player', seat);
      const given =
        player === undefined
          ? undefined
          : fields.maybe(
              'reward',
              reward(player, { point: labels.place ?? '', area: labels.place ?? '' }),
              null,
            );
      const after = fields.maybe('after', outcome(['next', 'page'], { area: labels.place ?? '' }), NO_AFTER);
      if (at === undefined || player === undefined || given === undefined || after === undefined)
        return undefined;
      const { batch } = fields.context;
      const { terrain } = scopeOf(batch.map, batch.scope);
      const chest = emptyChestAt(terrain, at);
      if (typeof chest !== 'string') {
        const stood =
          chest === null
            ? 'no object stands there'
            : chest.contents === null
              ? 'the object there is no chest'
              : `the chest there holds ${JSON.stringify(chest.contents)}`;
        const message = `got "${at.hx},${at.hy}", where ${stood}. The op lays no chest and empties none, which writes the terrain: it takes the node of a chest of contents ${EMPTY_TEXT}, which hand out nothing. Lay or empty the chest with the editor's objects first.`;
        fields.context.problems.push(problem([...fields.path, 'at'], 'invalidValue', message));
        return undefined;
      }
      const values = { at, chest: { name: chest, stands: true, full: false }, player, reward: given, after };
      return (map, subMap, folder) =>
        chestReward(
          map,
          subMap,
          values,
          {
            ...named(labels, folder),
            place: labels.place ?? '',
          },
          fields.context.batch.ports.content.people,
        );
    },
  },
} as const satisfies Readonly<Record<string, RecipeDef>>;

export type RecipeName = keyof typeof RECIPES;
export const RECIPE_DEFS: { readonly [N in RecipeName]: RecipeDef } = RECIPES;
export const RECIPE_NAMES = Object.keys(RECIPES) as RecipeName[];

/** The recipes the op refuses by name, each with why. */
export const REFUSED_RECIPES: Readonly<Record<string, string>> = {
  openPath:
    'write its rule as plain ops instead: removeObject at each point or removeObjectsInArea, then placeObject for a replacement',
  animalLair:
    'write its two rules as plain ops instead: one off with require "none" and animalCountInArea of the species, one on and repeating with ruleHolds of the first and a timePassed that spawns with spawnAnimal',
  subMapTrip:
    'it writes the shown map and a sub-map, and one call writes one scope: write the entrance rule in the main map and the exit rule in the sub-map, two apply_edits calls',
};

const waveCount = reader<number | 'endless'>(`1 to ${MAX_WAVES}, or "endless"`, (raw, path, context) =>
  raw === 'endless' ? 'endless' : integer(1, MAX_WAVES).read(raw, path, context),
);

const placeNames = (labels: Labels) => placeNamesOf(labels.rule);
const placeNamesOf = (name: string | undefined) => ({
  area: name ?? '',
  group: name ?? '',
  point: name ?? '',
});

/** The rule and page names most recipes take. */
const named = (labels: Labels, folder: FolderChoice) => ({
  folder,
  rule: labels.rule ?? '',
  page: labels.page ?? '',
});

/** The contents of a chest the recipe takes, which hand out nothing, so the chest pays only the rule's
 *  reward: the editor's empty chest, and the other row of the chest table that hands out nothing. */
const EMPTY_CONTENTS: ReadonlySet<ChestTypeName | undefined> = new Set([
  nameOfChestType(EMPTY_CHEST),
  nameOfChestType(CHEST_TYPES.nothing),
]);
/** `"empty" or "nothing"`, as a refusal names them. */
const EMPTY_TEXT = [...EMPTY_CONTENTS].map((name) => JSON.stringify(name)).join(' or ');

/** The name of the empty chest standing at `at`; null where no object stands, the contents of the
 *  object there where it is no empty chest. */
function emptyChestAt(
  terrain: EditorTerrain,
  at: { readonly hx: number; readonly hy: number },
): string | { readonly contents: ChestTypeName | null } | null {
  const object = objectAt(terrain, at.hx, at.hy);
  if (object === null) return null;
  return object.chest !== null && EMPTY_CONTENTS.has(object.chest) ? object.name : { contents: object.chest };
}
