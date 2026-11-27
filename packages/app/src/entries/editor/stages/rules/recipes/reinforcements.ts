import type { Seat } from '@open-northland/data/map-format';
import {
  blankResult,
  MAX_WAVE_MEN,
  type PlaceChoice,
  reinforcements,
  slotPick,
  type Troop,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { ShipChoice } from '../addons/choices.js';
import { noteLine } from '../listing.js';
import {
  type AmountRow,
  amountRows,
  choiceField,
  contentEntries,
  humanSeat,
  liveChoice,
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  placeField,
  placeMark,
  type RecipeContext,
  seated,
  seatField,
  switchField,
} from './fields.js';
import { tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** Editor design value: a profession added to the reinforcements brings five men. */
const DEFAULT_MEN = 5;
/** The fewest men of a profession the reinforcements bring. */
const LEAST_MEN = 1;
const LAND = 'land';
const SHIP = 'ship';

interface Draft {
  player: Seat | null;
  tribe: string | null;
  troops: AmountRow[];
  arrival: PlaceChoice<'point'> | null;
  byShip: boolean;
  ship: string | null;
  at: PlaceChoice<'point'> | null;
  board: PlaceChoice<'point'> | null;
  trigger: TriggerDraft;
  camera: boolean;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Posiłki” (RULES.md section 5, recipe 12): who gets which men, where they arrive, by land or by ship,
 *  when, the camera and a page. */
export function createReinforcementsForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.reinforcements;
  const blank = (): Draft => ({
    player: null,
    tribe: null,
    troops: [],
    arrival: null,
    byShip: false,
    ship: null,
    at: null,
    board: null,
    trigger: blankTrigger('time'),
    camera: true,
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.model);
    return seated(ctx.model, seat) ? seat : null;
  };
  const tribe = (): string | null => draft.tribe ?? tribeOf(ctx, player());
  const ship = (): ShipChoice | undefined =>
    draft.byShip ? ctx.choices.ships.find((choice) => choice.slug === draft.ship) : undefined;
  const lineMost = slotPick({ list: 'actions', line: blankResult('SetHumanX') }, 'amount');
  /** The most men the reinforcements bring: what one line brings at most, or the ship's seats. */
  const most = (): number =>
    Math.min(
      MAX_WAVE_MEN,
      lineMost.kind === 'number' ? lineMost.max : MAX_WAVE_MEN,
      ship()?.seats ?? MAX_WAVE_MEN,
    );
  const men = (): number => draft.troops.reduce((sum, troop) => sum + troop.amount, 0);
  /** The professions the men may be of: soldiers, those the ship takes aboard when they come by ship. */
  const professions = () => {
    const carried = ship()?.passengers;
    return carried === undefined || !draft.byShip
      ? ctx.choices.soldiers
      : ctx.choices.soldiers.filter((choice) => carried.has(choice.slug));
  };
  /** The draft's men of a profession the ship does not take, which a change of ship leaves behind. */
  const stranded = (): boolean =>
    draft.troops.some((row) => !professions().some((each) => each.slug === row.slug));

  const seat = seatField(ctx, 'recipe.reinforcements.player', said.player, player, (next) => {
    draft.player = next;
    draft.tribe = null;
  });
  const tribeField = choiceField(
    ctx,
    'recipe.reinforcements.tribe',
    said.tribe,
    () => contentEntries(ctx.choices.tribes),
    () => tribe() ?? '',
    (slug) => {
      draft.tribe = slug;
    },
  );
  const troops = amountRows(ctx, {
    key: 'recipe.reinforcements.troop',
    caption: said.troops,
    add: said.addTroop,
    remove: said.removeTroop,
    amount: said.amount,
    choices: professions,
    rows: () => draft.troops,
    bounds: { min: LEAST_MEN, max: MAX_WAVE_MEN },
    fresh: DEFAULT_MEN,
    most: ctx.choices.soldiers.length,
  });
  const tooMany = element('p', 'editor-fieldnote');
  const way = choiceField(
    ctx,
    'recipe.reinforcements.way',
    said.way,
    () => [
      { id: LAND, label: said.ways.land },
      { id: SHIP, label: said.ways.ship },
    ],
    () => (draft.byShip ? SHIP : LAND),
    (id) => {
      draft.byShip = id === SHIP;
    },
  );
  const arrival = placeField(ctx, {
    key: 'recipe.reinforcements.arrival',
    label: said.arrival,
    kind: 'point',
    recipe: own.names.reinforcements,
    proposed: said.arrivalProposed,
    read: () => draft.arrival,
    write: (choice) => {
      draft.arrival = choice;
    },
  });
  const shipField = choiceField(
    ctx,
    'recipe.reinforcements.ship',
    said.ship,
    () => contentEntries(ctx.choices.ships),
    () => draft.ship ?? '',
    (slug) => {
      draft.ship = slug;
    },
  );
  const at = placeField(ctx, {
    key: 'recipe.reinforcements.at',
    label: said.shipAt,
    kind: 'point',
    recipe: own.names.reinforcements,
    proposed: said.shipAtProposed,
    read: () => draft.at,
    write: (choice) => {
      draft.at = choice;
    },
  });
  const board = placeField(ctx, {
    key: 'recipe.reinforcements.board',
    label: said.board,
    kind: 'point',
    recipe: own.names.reinforcements,
    proposed: said.boardProposed,
    read: () => draft.board,
    write: (choice) => {
      draft.board = choice;
    },
  });
  const shipNote = noteLine(said.shipNote);
  const seats = element('p', 'editor-note');
  const trigger = triggerFields(ctx, {
    key: 'recipe.reinforcements.trigger',
    recipe: own.names.reinforcements,
    kinds: ['time', 'rule', 'reached'],
    draft: () => draft.trigger,
    seats: { player, other: () => null },
  });
  const camera = switchField(
    ctx,
    'recipe.reinforcements.camera',
    said.camera,
    () => draft.camera,
    (on) => {
      draft.camera = on;
    },
  );
  const room = noteLine(own.field.lobbyCamera);
  const page = pageField(ctx, {
    key: 'recipe.reinforcements.page',
    label: said.page,
    optional: true,
    read: () => draft,
    write: (next) => {
      draft.page = next;
    },
    title: (text) => {
      draft.title = text;
    },
    body: (text) => {
      draft.body = text;
    },
  });
  const who = element('div', 'editor-addon__grid');
  who.append(seat.element, tribeField.element, way.element, arrival.element);
  const sea = element('div', 'editor-addon__grid');
  sea.append(shipField.element, at.element, board.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(
    who,
    sea,
    shipNote,
    seats,
    troops.element,
    tooMany,
    trigger.element,
    camera.element,
    room,
    page.element,
  );
  const fits = (): boolean => men() <= most() && !stranded();

  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, tribeField, way, arrival, troops, trigger, camera, page]) control.show();
      setHidden(sea, !draft.byShip);
      setHidden(shipNote, !draft.byShip);
      if (draft.byShip) for (const control of [shipField, at, board]) control.show();
      const carried = ship();
      write(seats, carried === undefined ? '' : formatMessage(said.seats, { count: carried.seats }));
      setHidden(seats, carried === undefined);
      write(tooMany, stranded() ? said.notAboard : formatMessage(said.tooMany, { max: most() }));
      setHidden(tooMany, fits());
      setHidden(room, !draft.camera || ctx.model.main.script.lobby === undefined);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (player() === null || tribe() === null) parts.push(said.parts.player);
      if (draft.troops.length === 0 || !fits()) parts.push(said.parts.troops);
      if (liveChoice(ctx, draft.arrival) === null) parts.push(said.parts.arrival);
      if (draft.byShip && ship() === undefined) parts.push(said.parts.ship);
      if (draft.byShip && liveChoice(ctx, draft.at) === null) parts.push(said.parts.shipAt);
      if (draft.byShip && liveChoice(ctx, draft.board) === null) parts.push(said.parts.board);
      parts.push(...trigger.missing());
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const seatOf = player();
      const kindOf = tribe();
      const to = liveChoice(ctx, draft.arrival);
      const when = trigger.trigger();
      const carried = ship();
      const lies = liveChoice(ctx, draft.at);
      const boards = liveChoice(ctx, draft.board);
      if (seatOf === null || kindOf === null || to === null || when === null)
        throw new Error('rules: the reinforcements recipe misses a field');
      const bySea =
        draft.byShip && carried !== undefined && lies !== null && boards !== null
          ? { vehicleType: carried.slug, seats: carried.seats, at: lies, board: boards }
          : null;
      if (draft.byShip && bySea === null) throw new Error('rules: the reinforcements recipe misses its ship');
      return reinforcements(
        ctx.model,
        {
          player: seatOf,
          tribe: kindOf,
          troops: draft.troops.map(({ slug, amount }): Troop => ({ job: slug, amount })),
          arrival: to,
          ship: bySea,
          trigger: when,
          camera: draft.camera,
          page: pageChoice(draft),
        },
        {
          folder: own.names.reinforcements,
          rule: said.rule,
          page: said.pageLabel,
          men: said.men,
          ship: said.shipGroup,
        },
      );
    },
    places: () =>
      [
        placeMark(ctx, draft.arrival, said.arrivalProposed),
        ...(draft.byShip
          ? [placeMark(ctx, draft.at, said.shipAtProposed), placeMark(ctx, draft.board, said.boardProposed)]
          : []),
        ...trigger.places(),
      ].flatMap((mark) => (mark === null ? [] : [mark])),
    reset() {
      draft = blank();
    },
  };
}
