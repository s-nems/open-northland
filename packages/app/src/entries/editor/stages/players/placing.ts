import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  DEFAULT_KIT,
  KITS,
  type KitId,
  kitOf,
  MIN_START_GAP_HEXES,
  moveStart,
  type PlacedShape,
  placeStart,
  playerStep,
  type StartChange,
  type StartGround,
  type StartNode,
  scriptEdit,
  seatControl,
  shapeOf,
} from '@open-northland/editor/players';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { PlayersContext } from './context.js';
import { type OtherStart, type StartRefusal, startGround, startRefusal } from './start-ground.js';
import { contentName, type PlayersView, seatName, seatText } from './view.js';

type Unit = ScriptDocument['units'][number];

/** The id of a headquarters the ghost shows where no start may stand: no unit of the map. */
const PREVIEW_ID = 'u0';

/** Where the seats' starts are placed and moved from the stage (UI.md "Placing a start"). */
export interface StartPlacing {
  /** Arm the map for `seat`'s start: „Postaw start” while it has none, „Przestaw” once it has. */
  arm(seat: Seat): void;
  /** The seat whose start the map is armed for, or null. */
  armed(): Seat | null;
  /** The kit `seat`'s start is placed with or was last given this session, which sizes its ground. */
  kitOf(view: PlayersView, seat: Seat): KitId;
  /** Remember that `seat`'s start was given `kit`. */
  chose(seat: Seat, kit: KitId): void;
  /** Why the map refused a start's edit, in words. */
  refusalText(view: PlayersView, refusal: StartRefusal): string;
  /** Put `change` in place as the undo step `step`, its units held on the map until the world has them;
   *  the words of why the map refused it instead, or null. */
  commit(view: PlayersView, change: StartChange, step: Parameters<typeof playerStep>): string | null;
}

/** What the placing tells the stage: the armed seat changed, a start was placed or moved. */
export interface PlacingEvents {
  changed(seat: Seat | null): void;
}

/**
 * The armed map of a seat's start: the banner and the left button's words name the player, the ghost
 * follows the cursor with the start's ground and its units, red with the reason where the start may not
 * stand, and a click places the start as one undo step and arms the next player without one, or moves
 * it and ends. A refused click places nothing and says why in a toast.
 */
export function createStartPlacing(ctx: PlayersContext, events: PlacingEvents): StartPlacing {
  const own = ctx.words.players.placing;
  /** The kit each seat's start was last given or is to be placed with, this session. */
  const chosen = new Map<Seat, KitId>();
  let armedSeat: Seat | null = null;

  const kitFor = (view: PlayersView, seat: Seat): KitId =>
    chosen.get(seat) ?? kitOf(view.script, seat, ctx.choices.isHeadquarters) ?? DEFAULT_KIT;

  const chip = (view: PlayersView, seat: Seat): string => {
    const entry = view.script.seats.find((row) => row.seat === seat);
    return formatMessage(ctx.words.players.chip, {
      seat,
      name: entry === undefined ? '' : seatName(view, entry),
    });
  };

  const refusalText = (view: PlayersView, refusal: StartRefusal): string => {
    const { hexNames } = ctx.map.world();
    switch (refusal.kind) {
      case 'edge':
        return own.reasons.edge;
      case 'water':
        return own.reasons.water;
      case 'taken': {
        const thing = refusal.taker === null ? null : hexNames.thing(refusal.taker);
        return thing === null
          ? own.reasons.takenUnknown
          : formatMessage(own.reasons.taken, { thing: thing.name });
      }
      case 'ground':
        // A node beside rock or water may read as meadow, so the ground is not named.
        return refusal.building ? own.reasons.ground : own.reasons.stand;
      case 'gap':
        return formatMessage(own.reasons.gap, {
          player: seatText(ctx.words.players, view, refusal.seat),
          gap: MIN_START_GAP_HEXES,
        });
    }
  };

  /** The starts of the other seats, which a start keeps its gap from. */
  const othersOf = (view: PlayersView, seat: Seat): OtherStart[] =>
    [...view.holdings].flatMap(([other, { start }]) =>
      other === seat ? [] : [{ seat: other, hx: start.hx, hy: start.hy }],
    );

  /** What the start of `seat` would stand as on `ground`: the unit it starts at, or the kit's
   *  headquarters of its tribe. Null for a tribe without one. */
  const startShape = (view: PlayersView, seat: Seat, ground: StartGround): PlacedShape | null => {
    const start = view.holdings.get(seat)?.start;
    if (start !== undefined) return shapeOf(start, ground, start);
    const tribe = view.script.seats.find((row) => row.seat === seat)?.tribe;
    const headquarters = tribe === undefined ? undefined : ctx.choices.houses.headquarters(tribe);
    return headquarters === undefined ? null : { kind: 'building', ...headquarters };
  };

  /** The start of `seat` on `at`: why it may not stand there, or the edit that puts it there. */
  const trial = (
    view: PlayersView,
    seat: Seat,
    at: StartNode,
  ): { readonly refusal: StartRefusal | string } | { readonly change: StartChange } => {
    const moving = view.holdings.has(seat);
    const ground = startGround(ctx.map.world(), ctx.choices.footprint, moving ? seat : null);
    const shape = startShape(view, seat, ground);
    if (shape === null) return { refusal: own.noHeadquarters };
    const refusal = startRefusal(ground, ctx.map.world(), shape, at, othersOf(view, seat));
    if (refusal !== null) return { refusal };
    const change = moving
      ? moveStart(view.script, seat, at, ground, ctx.choices.isHeadquarters)
      : placeStart(view.script, seat, kitFor(view, seat), ctx.choices.houses, at, ground);
    return change === null ? { refusal: own.noHeadquarters } : { change };
  };
  const reasonOf = (view: PlayersView, refusal: StartRefusal | string): string =>
    typeof refusal === 'string' ? refusal : refusalText(view, refusal);
  /** A unit of the map by the game's name for it; null for a kind the stage does not name. */
  const unitName = (unit: Unit): string | null => {
    if (unit.kind === 'person') return contentName(ctx.words, ctx.choices, 'job', unit.job);
    if (unit.kind !== 'building') return null;
    const type = ctx.choices.houseType(unit.house, unit.level);
    return type === undefined ? unit.house : contentName(ctx.words, ctx.choices, 'houseType', type.building);
  };
  const changeRefusal = (change: StartChange): string | null => {
    if (!('refused' in change)) return null;
    if (change.refused === 'noFreeId') return ctx.words.shell.noFreeId;
    if (change.refused === 'noRoom') return own.noRoom;
    const name = change.by === undefined ? null : unitName(change.by);
    return name === null ? own.reasons.takenUnknown : formatMessage(own.reasons.taken, { thing: name });
  };

  const hover = (seat: Seat, at: Tile | null, mouse: string): string | null => {
    if (at === null) {
      ctx.map.ghost(null);
      ctx.map.units.hover(null, false);
      return null;
    }
    const view = ctx.read();
    const node = { hx: at.col, hy: at.row };
    const kit = KITS[kitFor(view, seat)];
    const tried = trial(view, seat, node);
    const refused = 'refusal' in tried ? reasonOf(view, tried.refusal) : changeRefusal(tried.change);
    const colour = ctx.map.ownerColour(seat);
    ctx.map.ghost({
      ...node,
      colour,
      footprint: kit.footprint,
      ring: kit.ring,
      label:
        refused === null
          ? formatMessage(own.label, { player: chip(view, seat), x: at.col, y: at.row })
          : formatMessage(own.refusedLabel, { reason: refused }),
      refused: refused !== null,
    });
    const placed = 'change' in tried && !('refused' in tried.change) ? tried.change.placed : null;
    ctx.map.units.hover(placed ?? refusedStart(view, seat, node), placed === null);
    return refused === null ? mouse : formatMessage(own.refusedMouse, { reason: refused });
  };

  /** The headquarters a refused start shows red at `at`; none for a start that is not one. */
  const refusedStart = (view: PlayersView, seat: Seat, at: StartNode): Unit[] => {
    const start = view.holdings.get(seat)?.start;
    const tribe = view.script.seats.find((row) => row.seat === seat)?.tribe;
    const house =
      start?.kind === 'building'
        ? start
        : start === undefined && tribe !== undefined
          ? ctx.choices.houses.headquarters(tribe)
          : undefined;
    // Only a building shows as a ghost; the stage's ghost names why for any other start.
    return house === undefined
      ? []
      : [{ id: PREVIEW_ID, kind: 'building', seat, house: house.house, level: house.level, ...at }];
  };

  /** The next seat after `seat` in number order without a start that the map shows. */
  const nextWithout = (view: PlayersView, seat: Seat): Seat | null => {
    const open = view.script.seats.filter(
      (entry) => !view.holdings.has(entry.seat) && seatControl(view.script, entry) !== 'closed',
    );
    return (open.find((entry) => entry.seat > seat) ?? open[0])?.seat ?? null;
  };

  const commit: StartPlacing['commit'] = (view, change, step) => {
    if ('refused' in change) return changeRefusal(change);
    ctx.commit(scriptEdit(playerStep(...step), view.script, change.script));
    ctx.map.units.hold(change.placed);
    return null;
  };

  const place = (seat: Seat, at: Tile): void => {
    const view = ctx.read();
    const moving = view.holdings.has(seat);
    const tried = trial(view, seat, { hx: at.col, hy: at.row });
    const refused =
      'refusal' in tried
        ? reasonOf(view, tried.refusal)
        : commit(view, tried.change, [moving ? 'moveStart' : 'start', { seat }]);
    if (refused !== null) {
      ctx.toast(formatMessage(own.refusedToast, { reason: refused }));
      // A move ends with its click; a refused one stays armed for another.
      if (moving) arm(seat);
      return;
    }
    if (moving) {
      finish(null);
      return;
    }
    const next = nextWithout(ctx.read(), seat);
    if (next === null) {
      ctx.map.cancel();
      ctx.toast(own.allPlaced);
    } else arm(next);
  };

  const finish = (seat: Seat | null): void => {
    armedSeat = seat;
    if (seat === null) {
      ctx.map.ghost(null);
      ctx.map.units.hover(null, false);
    }
    events.changed(seat);
  };

  function arm(seat: Seat): void {
    const view = ctx.read();
    const moving = view.holdings.has(seat);
    const player = seatText(ctx.words.players, view, seat);
    const mouse = formatMessage(moving ? own.moveMouse : own.placeMouse, { player });
    ctx.map.arm({
      purpose: formatMessage(moving ? own.moveBanner : own.placeBanner, { player }),
      mouse,
      drag: null,
      stays: !moving,
      cursor: 'crosshair',
      hovering: (at, offMap) => hover(seat, offMap ? null : at, mouse),
      picked: (at) => place(seat, at),
      enter: (at) => place(seat, at),
      cancelled: () => {
        if (armedSeat === seat) finish(null);
      },
    });
    finish(seat);
  }

  return {
    arm,
    armed: () => armedSeat,
    kitOf: kitFor,
    chose: (seat, kit) => chosen.set(seat, kit),
    refusalText,
    commit,
  };
}
