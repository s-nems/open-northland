import type { Seat } from '@open-northland/data';
import {
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  hexDistanceBetween,
  MISSION_SPAWN_HUMANS,
} from '@open-northland/data';
import { groundKindAt } from '@open-northland/editor/objects';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import { firstNode, type PlaceChoice, reinforcements, type Troop } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { ShipChoice } from '../../../reading/choices.js';
import { type AmountRow, amountRows } from './fields/amounts.js';
import { choiceField, contentEntries, type RecipeContext, switchField } from './fields/form.js';
import { type PageDraft, pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { humanSeat, seated, seatField } from './fields/seats.js';
import { tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** Editor design value: the most hexes from the ship's place the men may appear, so they stand on its
 *  shore and walk aboard. */
const BOARD_REACH = 12;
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

/** „Posiłki”: who gets which men, where they arrive, by land or by ship,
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
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const tribe = (): string | null => draft.tribe ?? tribeOf(ctx, player());
  const ship = (): ShipChoice | undefined =>
    draft.byShip ? ctx.choices.ships.find((choice) => choice.slug === draft.ship) : undefined;
  /** The most men the reinforcements bring: what one line places at most, or the ship's seats. */
  const most = (): number => Math.min(MISSION_SPAWN_HUMANS, ship()?.seats ?? MISSION_SPAWN_HUMANS);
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
    bounds: { min: LEAST_MEN, max: MISSION_SPAWN_HUMANS },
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
  /** `count` hexes in the plural form the number takes. */
  const hexes = (count: number): string =>
    formatMessage(ctx.reading.context.plural(count, ctx.words.rules.vocabulary.values.hexes), { count });
  // A ship off any shore never moors, and men off its shore never board: the dock would wait for ever.
  const shipOff = element('p', 'editor-fieldnote');
  at.element.append(shipOff);
  const boardOff = element('p', 'editor-fieldnote');
  write(boardOff, formatMessage(said.boardOnLand, { hexes: hexes(BOARD_REACH) }));
  board.element.append(boardOff);
  const shipNote = noteLine(said.shipNote);
  const seats = element('p', 'editor-note');
  const trigger = triggerFields(ctx, {
    key: 'recipe.reinforcements.trigger',
    recipe: own.names.reinforcements,
    draft: () => draft.trigger,
    seats: { player, other: () => null },
    except: ['start'],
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
  const who = element('div', 'editor-form__grid');
  who.append(seat.element, tribeField.element, arrival.element);
  const sea = element('div', 'editor-form__grid');
  sea.append(shipField.element, at.element, board.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(
    who,
    way.element,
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
  /** Node of the draft's place `choice` while the map holds it. */
  const spot = (choice: PlaceChoice<'point'> | null): { hx: number; hy: number } | null => {
    const live = liveChoice(ctx, choice);
    if (live === null) return null;
    if (!('held' in live)) return live.place;
    const held = ctx.reading.names.place(live.held);
    return held === undefined ? null : firstNode(held);
  };
  const groundAt = (hx: number, hy: number): number => {
    const { terrain } = ctx.scope;
    const inside =
      hx >= 0 &&
      hy >= 0 &&
      hx < terrain.width * HALF_CELLS_PER_CELL &&
      hy < terrain.height * HALF_CELLS_PER_CELL;
    return inside ? groundKindAt(terrain, ctx.grounds, hx, hy) : GROUND_VOID;
  };
  /** Whether land lies within `reach` hexes of node `(hx, hy)`. */
  const landNear = (hx: number, hy: number, reach: number): boolean => {
    for (let y = hy - reach; y <= hy + reach; y++)
      for (let x = hx - 2 * reach; x <= hx + 2 * reach; x++)
        if (hexDistanceBetween(x, y, hx, hy) <= reach && groundAt(x, y) === GROUND_LAND) return true;
    return false;
  };
  /** The ship's place is water with land within its door's reach, where it lies moored at the start. */
  const shipMoors = (): boolean => {
    const lies = spot(draft.at);
    const door = ship()?.door ?? 0;
    return lies === null || (groundAt(lies.hx, lies.hy) === GROUND_WATER && landNear(lies.hx, lies.hy, door));
  };
  /** The men appear on land within {@link BOARD_REACH} of the ship, where they walk aboard. */
  const boardsBeside = (): boolean => {
    const from = spot(draft.board);
    const lies = spot(draft.at);
    if (from === null || lies === null) return true;
    return (
      groundAt(from.hx, from.hy) === GROUND_LAND &&
      hexDistanceBetween(from.hx, from.hy, lies.hx, lies.hy) <= BOARD_REACH
    );
  };

  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, tribeField, way, arrival, troops, trigger, camera, page]) control.show();
      setHidden(sea, !draft.byShip);
      setHidden(shipNote, !draft.byShip);
      if (draft.byShip) for (const control of [shipField, at, board]) control.show();
      write(shipOff, formatMessage(said.shipOnWater, { hexes: hexes(ship()?.door ?? 0) }));
      setHidden(shipOff, shipMoors());
      setHidden(boardOff, boardsBeside());
      const carried = ship();
      write(seats, carried === undefined ? '' : formatMessage(said.seats, { count: carried.seats }));
      setHidden(seats, carried === undefined);
      write(tooMany, stranded() ? said.notAboard : formatMessage(said.tooMany, { max: most() }));
      setHidden(tooMany, fits());
      setHidden(room, !draft.camera || !playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap));
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (player() === null || tribe() === null) parts.push(said.parts.player);
      if (draft.troops.length === 0 || !fits()) parts.push(said.parts.troops);
      if (liveChoice(ctx, draft.arrival) === null) parts.push(said.parts.arrival);
      if (draft.byShip && ship() === undefined) parts.push(said.parts.ship);
      if (draft.byShip && (liveChoice(ctx, draft.at) === null || !shipMoors())) parts.push(said.parts.shipAt);
      if (draft.byShip && (liveChoice(ctx, draft.board) === null || !boardsBeside()))
        parts.push(said.parts.board);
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
        ctx.scope.subMap,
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
          ashore: said.ashore,
          arrived: said.arrived,
          landing: said.landing,
        },
        ctx.reading.names.people,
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
