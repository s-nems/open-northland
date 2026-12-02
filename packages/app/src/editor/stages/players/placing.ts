import type { MapNode, Seat } from '@open-northland/data';
import {
  DEFAULT_KIT,
  KITS,
  type KitId,
  kitOf,
  MIN_START_GAP_HEXES,
  moveStart,
  placeStart,
  playerStep,
  type StartChange,
  type StartGround,
  seatControl,
  startEdit,
} from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';
import { formatMessage } from '../../../i18n/index.js';
import type { Tile } from '../../../view/picking.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { seatNaming, seatText } from '../../shell/seat-ink.js';
import { contentName, personName } from '../../units/names.js';
import {
  type OtherStart,
  type StartRefusal,
  startGround,
  startRefusal,
  type WorldGround,
} from '../../units/start-ground.js';
import { PREVIEW_UNIT_ID } from '../../view/unit-preview.js';
import type { PlayersContext } from './context.js';
import { type PlayersView, seatName } from './view.js';

type Unit = ScriptDocument['units'][number];

/** Where the seats' starts are placed and moved from the stage. */
export interface StartPlacing {
  /** Arm the map for `seat`'s start: placing its kit while it has no headquarters, „Przestaw” once it has.
   *  A pick armed before gives way to it. */
  arm(seat: Seat): void;
  /** The seat whose start the map is armed for, or null. */
  armed(): Seat | null;
  /** The kit `seat`'s start is placed with or was last given this session, which sizes its ground. */
  kitOf(view: PlayersView, seat: Seat): KitId;
  /** Remember that `seat`'s start was given `kit`. */
  chose(seat: Seat, kit: KitId): void;
  /** The ground an edit of `seat`'s start places units on, the start's own units leaving it. */
  ground(seat: Seat): StartGround;
  /** Put `change` in place as the undo step `step`, its units held on the map until the world has them;
   *  the words of why the map refused it instead, or null. */
  commit(view: PlayersView, change: StartChange, step: Parameters<typeof playerStep>): string | null;
}

/** What the placing tells the stage: the armed seat changed, a start was placed or moved. */
export interface PlacingEvents {
  changed(seat: Seat | null): void;
  /** The map is armed no more: the keyboard goes back to the control of key `from` that armed it for
   *  `seat`, where it fell to the page. */
  ended(from: string | null, seat: Seat): void;
}

/**
 * The armed map of a seat's start: the banner and the left button's words name the player, the ghost
 * follows the cursor with the start's ground and its units, red with the reason where the start may not
 * stand, and a click places the start as one undo step and arms the next open player that owns no unit,
 * or moves it and ends. A refused click places nothing and says why in a toast.
 */
export function createStartPlacing(ctx: PlayersContext, events: PlacingEvents): StartPlacing {
  const own = ctx.words.players.placing;
  /** The kit each seat's start was last given or is to be placed with, this session. */
  const chosen = new Map<Seat, KitId>();
  let armedSeat: Seat | null = null;
  /** The key of the control that armed the map, which the keyboard goes back to once it ends. */
  let armedFrom: string | null = null;

  const groundOf = (view: PlayersView, seat: Seat): WorldGround => {
    const start = view.starts.get(seat);
    return startGround(
      ctx.map.world(),
      ctx.choices.footprint,
      start === undefined ? null : { seat, units: start.units },
    );
  };
  const kitFor = (view: PlayersView, seat: Seat): KitId => {
    const start = view.starts.get(seat);
    return chosen.get(seat) ?? (start === undefined ? null : kitOf(start)) ?? DEFAULT_KIT;
  };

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
        return thing === null ? own.reasons.takenUnknown : takenText(view, thing.name, thing.owner);
      }
      case 'ground':
        // A node beside rock or water may read as meadow, so the ground is not named; a part of the
        // building past the anchor is, since the hex line reads the anchor alone.
        if (!refusal.building) return own.reasons.stand;
        return refusal.part === 'anchor'
          ? own.reasons.ground
          : refusal.part === 'walls'
            ? own.reasons.groundWalls
            : own.reasons.groundMargin;
      case 'gap':
        return formatMessage(own.reasons.gap, {
          player: seatText(ctx.words.shell, refusal.seat, seatNaming(view, refusal.seat)),
          gap: MIN_START_GAP_HEXES,
        });
    }
  };

  /** „za blisko: Kobieta, gracz 1 (czerwony)”: a thing by its name and, for one a player owns, the player. */
  const takenText = (view: PlayersView, thing: string, owner: number | null): string =>
    owner === null || !view.script.seats.some((entry) => entry.seat === owner)
      ? formatMessage(own.reasons.taken, { thing })
      : formatMessage(own.reasons.takenOwned, {
          thing,
          player: seatText(ctx.words.shell, owner, seatNaming(view, owner)),
        });

  /** The starts of the other seats, which a start keeps its gap from. */
  const othersOf = (view: PlayersView, seat: Seat): OtherStart[] =>
    [...view.starts].flatMap(([other, { headquarters }]) =>
      other === seat ? [] : [{ seat: other, hx: headquarters.hx, hy: headquarters.hy }],
    );

  /** The headquarters the start of `seat` stands as: its own, or the kit's of its tribe. Undefined for a
   *  tribe without one. */
  const headquartersFor = (
    view: PlayersView,
    seat: Seat,
  ): { readonly house: string; readonly level: number } | undefined => {
    const start = view.starts.get(seat);
    if (start !== undefined) return start.headquarters;
    const tribe = view.script.seats.find((row) => row.seat === seat)?.tribe;
    return tribe === undefined ? undefined : ctx.choices.houses.headquarters(tribe);
  };

  /** The start of `seat` on `at`: why it may not stand there, or the edit that puts it there. */
  const trial = (
    view: PlayersView,
    seat: Seat,
    at: MapNode,
  ): { readonly refusal: StartRefusal | string } | { readonly change: StartChange } => {
    const moving = view.starts.has(seat);
    const ground = groundOf(view, seat);
    const headquarters = headquartersFor(view, seat);
    if (headquarters === undefined) return { refusal: own.noHeadquarters };
    const shape = { kind: 'building', house: headquarters.house, level: headquarters.level } as const;
    const refusal = startRefusal(ground, ctx.map.world(), shape, at, othersOf(view, seat));
    if (refusal !== null) return { refusal };
    const change = moving
      ? moveStart(view.script, seat, at, ground, ctx.choices.isHeadquarters)
      : placeStart(view.script, seat, kitFor(view, seat), ctx.choices.houses, at, ground);
    return change === null ? { refusal: own.noHeadquarters } : { change };
  };
  const reasonOf = (view: PlayersView, refusal: StartRefusal | string): string =>
    typeof refusal === 'string' ? refusal : refusalText(view, refusal);
  /** A unit of the map by the game's name for it; null for a species or vehicle the content lacks. */
  const unitName = (unit: Unit): string | null => {
    if (unit.kind === 'person') return personName(ctx.words, ctx.choices, unit);
    // An animal, a vehicle and a signpost by the names the hex line gives them in the world.
    const { hexNames } = ctx.map.world();
    if (unit.kind === 'animal') return hexNames.unitName('animal', unit.species);
    if (unit.kind === 'vehicle') return hexNames.unitName('vehicle', unit.vehicleType);
    if (unit.kind === 'signpost') return hexNames.unitName('signpost', '');
    const type = ctx.choices.houseType(unit.house, unit.level);
    return type === undefined ? unit.house : contentName(ctx.words, ctx.choices, 'houseType', type.building);
  };
  const changeRefusal = (change: StartChange): string | null => {
    if (!('refused' in change)) return null;
    if (change.refused === 'noFreeId') return ctx.words.shell.noFreeId;
    if (change.refused === 'noRoom') return own.reasons.noRoom;
    if (change.refused === 'edge') return own.reasons.edge;
    const name = change.by === undefined ? null : unitName(change.by);
    const owner = change.by?.seat;
    return name === null
      ? own.reasons.takenUnknown
      : takenText(ctx.read(), name, typeof owner === 'number' ? owner : null);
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
      seat,
      ...node,
      colour,
      footprint: kit.footprint,
      ring: kit.ring,
      label:
        refused === null
          ? formatMessage(own.label, { player: chip(view, seat), x: at.col, y: at.row })
          : formatMessage(own.refusedLabel, { reason: refused }),
      refused: refused !== null,
      blocker: blockerOf(tried),
    });
    const placed = 'change' in tried && !('refused' in tried.change) ? tried.change.placed : null;
    ctx.map.units.hover(placed ?? refusedStart(view, seat, node), placed === null);
    return refused === null ? mouse : formatMessage(own.refusedMouse, { reason: refused });
  };

  /** The node in the way of a refused start: what takes it or its ground, or the unit an edit names. */
  const blockerOf = (
    tried: { readonly refusal: StartRefusal | string } | { readonly change: StartChange },
  ): MapNode | null => {
    if ('refusal' in tried) {
      const { refusal } = tried;
      return typeof refusal !== 'string' && (refusal.kind === 'taken' || refusal.kind === 'ground')
        ? refusal.at
        : null;
    }
    const { change } = tried;
    return 'refused' in change && change.by !== undefined ? { hx: change.by.hx, hy: change.by.hy } : null;
  };

  /** The headquarters a refused start shows red at `at`. */
  const refusedStart = (view: PlayersView, seat: Seat, at: MapNode): Unit[] => {
    const house = headquartersFor(view, seat);
    return house === undefined
      ? []
      : [{ id: PREVIEW_UNIT_ID, kind: 'building', seat, house: house.house, level: house.level, ...at }];
  };

  /** The next seat after `seat` in number order that has nothing to start with: an open one that owns no
   *  unit. A seat with units but no headquarters starts with them. */
  const nextWithout = (view: PlayersView, seat: Seat): Seat | null => {
    const open = view.script.seats.filter(
      (entry) => !view.holdings.has(entry.seat) && seatControl(view.script, entry) !== 'closed',
    );
    return (open.find((entry) => entry.seat > seat) ?? open[0])?.seat ?? null;
  };

  const commit: StartPlacing['commit'] = (view, change, step) => {
    if ('refused' in change) return changeRefusal(change);
    ctx.commit(startEdit(playerStep(...step), view.script, change.script));
    ctx.map.units.hold(change.placed);
    return null;
  };

  const place = (seat: Seat, at: Tile): void => {
    const view = ctx.read();
    const moving = view.starts.has(seat);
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
    const was = armedSeat;
    armedSeat = seat;
    if (seat === null && was !== null) {
      events.ended(armedFrom, was);
      armedFrom = null;
    }
    if (seat === null) {
      ctx.map.ghost(null);
      ctx.map.units.hover(null, false);
    }
    events.changed(seat);
  };

  function arm(seat: Seat): void {
    // The control that armed the map, kept through the chain of players it walks on to.
    const from = document.activeElement?.getAttribute(KEY_ATTRIBUTE) ?? null;
    if (from !== null) armedFrom = from;
    const view = ctx.read();
    const moving = view.starts.has(seat);
    const player = seatText(ctx.words.shell, seat, seatNaming(view, seat));
    const mouse = formatMessage(moving ? own.moveMouse : own.placeMouse, { player });
    // The pick armed before gives way without ending: the keyboard stays with the banner.
    armedSeat = null;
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
    ground: (seat) => groundOf(ctx.read(), seat),
    commit,
  };
}
