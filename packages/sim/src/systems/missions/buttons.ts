import type { ButtonIcon, MissionButton } from '@open-northland/data';
import { NAMED_SEAT_PLAYER } from '@open-northland/data';
import {
  forgetSeatButton,
  isValidPlayer,
  MAX_PLAYERS,
  missionsEnabled,
  type SeatButton,
  seatButton,
  writeSeatButton,
} from '../../components/index.js';
import { assertNever } from '../../core/brand.js';
import type { ButtonCommand } from '../../core/commands/button.js';
import { TICKS_PER_SECOND } from '../../core/loop.js';
import type { DeepReadonly, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import type { MissionPass } from './pass.js';
import type { MissionResultOp, MissionScript } from './script.js';
import { actIsWaitedFor, runActPass } from './system.js';
import { seatStockReader, takeFromSeat } from './tributes.js';

type ButtonOp = Extract<
  MissionResultOp,
  { opcode: 'ShowButton' | 'HideButton' | 'LockButton' | 'UnlockButton' }
>;

/** One button a seat holds shown, as the HUD lists it. */
export interface ShownButton {
  /** The button's index in the script's buttons, which the `pressButton` command names. */
  readonly button: number;
  readonly stringId: number;
  readonly hintStringId: number | null;
  readonly icon: ButtonIcon;
  readonly pinned: boolean;
  readonly locked: boolean;
  /** The reason a locked button gives, an id in the map's string table; null for none. */
  readonly lockStringId: number | null;
  /** The tick from which a press is taken again; at or before the current tick when it is ready. */
  readonly readyTick: number;
  /** What an answered press costs, each good with what the seat's houses hold of it; empty for a
   *  free one. */
  readonly cost: readonly { readonly good: number; readonly amount: number; readonly onHand: number }[];
  /** Whether the seat's houses hold the whole cost now; a press is refused while they do not. */
  readonly payable: boolean;
}

/** Show, hide, lock or unlock a button for the line's seat, or for every seat: whether a seat holds a
 *  button shown and whether it is locked are two things, each changed alone. A button the script lacks and
 *  a seat outside the table are reported. */
export function scriptButton(pass: MissionPass, mission: number, op: ButtonOp): void {
  const every = op.player === NAMED_SEAT_PLAYER;
  const definition = pass.script.buttons?.[op.button];
  if (definition === undefined || (!every && !isValidPlayer(op.player))) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  for (let player = every ? 0 : op.player; player < (every ? MAX_PLAYERS : op.player + 1); player++) {
    writeSeatButton(pass.world, op.button, player, definition.shownAtStart === true, (state) => {
      switch (op.opcode) {
        case 'ShowButton':
          state.shown = true;
          return;
        case 'HideButton':
          state.shown = false;
          return;
        case 'LockButton':
          state.locked = true;
          state.lockStringId = op.stringId;
          return;
        case 'UnlockButton':
          state.locked = false;
          state.lockStringId = undefined;
          return;
        default:
          assertNever(op);
      }
    });
  }
  pass.ctx.events.emit({ kind: 'missionButtons', seat: every ? null : op.player });
}

const NO_COST: NonNullable<MissionButton['cost']> = [];
const FREE = { onHand: [], payable: true } as const;
const SHOWN_AT_START: DeepReadonly<SeatButton> = { shown: true, locked: false, readyTick: 0 };

/** How `player` holds `button`: as a rule or a press left it, else as the button starts. */
function heldButton(
  world: World,
  definition: MissionButton,
  button: number,
  player: number,
): DeepReadonly<SeatButton> | undefined {
  return seatButton(world, button, player) ?? (definition.shownAtStart === true ? SHOWN_AT_START : undefined);
}

/**
 * The `pressButton` command: a button the seat holds shown, unlocked and ready takes the press, and the
 * missions that wait for it are judged at once ({@link runActPass}). Where one of them fires, a
 * once-only button leaves the seat, a waiting one starts its wait and a button with a cost takes it
 * from the seat's houses; a seat whose houses do not hold the cost presses nothing.
 */
export function pressButton(world: World, ctx: SystemContext, command: ButtonCommand): void {
  const script = ctx.missions;
  const definition = script?.buttons?.[command.button];
  if (script === undefined || definition === undefined || !missionsEnabled(world)) return;
  const held = heldButton(world, definition, command.button, command.player);
  if (held === undefined || !held.shown || held.locked || ctx.tick < held.readyTick) return;
  const cost = definition.cost ?? NO_COST;
  if (cost.length > 0 && !seatStockReader(world, ctx, command.player)(cost).payable) return;
  const act = { kind: 'press', button: command.button, player: command.player } as const;
  // A press no switched-on rule waits for leaves the world as it was.
  if (!actIsWaitedFor(world, script, act)) return;
  if (!definition.once && definition.cooldownSeconds === 0) {
    if (runActPass(world, ctx, script, act)) pay(world, ctx, command.player, cost);
    return;
  }
  // The button is spent before its rules run, so one of them may show it again; a press no rule
  // answered spends nothing.
  const { shown, readyTick } = held;
  const untouched = seatButton(world, command.button, command.player) === undefined;
  const startsShown = definition.shownAtStart === true;
  writeSeatButton(world, command.button, command.player, startsShown, (state) => {
    if (definition.once) state.shown = false;
    state.readyTick = ctx.tick + definition.cooldownSeconds * TICKS_PER_SECOND;
  });
  if (runActPass(world, ctx, script, act)) {
    pay(world, ctx, command.player, cost);
    ctx.events.emit({ kind: 'missionButtons', seat: command.player });
    return;
  }
  if (untouched) {
    forgetSeatButton(world, command.button, command.player);
    return;
  }
  writeSeatButton(world, command.button, command.player, startsShown, (state) => {
    state.shown = shown;
    state.readyTick = readyTick;
  });
}

/** An answered press takes its cost after its rules ran, so they judged the stock the press was allowed
 *  on; goods those rules took themselves are no longer there to take. */
function pay(
  world: World,
  ctx: SystemContext,
  player: number,
  cost: NonNullable<MissionButton['cost']>,
): void {
  if (cost.length > 0) takeFromSeat(world, ctx, player, cost);
}

/** The buttons `player` holds shown, ascending by button, as detached rows. */
export function shownButtons(
  world: World,
  ctx: ContentContext,
  script: MissionScript | undefined,
  player: number,
): ShownButton[] {
  const shown: ShownButton[] = [];
  const stockOf = seatStockReader(world, ctx, player);
  for (const [button, definition] of (script?.buttons ?? []).entries()) {
    const state = heldButton(world, definition, button, player);
    if (state?.shown !== true) continue;
    const cost = definition.cost ?? NO_COST;
    const stock = cost.length === 0 ? FREE : stockOf(cost);
    shown.push({
      button,
      stringId: definition.stringId,
      hintStringId: definition.hintStringId ?? null,
      icon: definition.icon,
      pinned: definition.pinned,
      locked: state.locked,
      lockStringId: state.lockStringId ?? null,
      readyTick: state.readyTick,
      cost: cost.map((each, at) => ({ ...each, onHand: stock.onHand[at] ?? 0 })),
      payable: stock.payable,
    });
  }
  return shown;
}
