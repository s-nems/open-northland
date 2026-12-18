import type { DeepReadonly, World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';

/** How one seat holds one button of the map's script. */
export interface SeatButton {
  shown: boolean;
  /** Shown but refusing a press. */
  locked: boolean;
  /** The reason a locked button gives, an id in the map's own string table; absent for none. */
  lockStringId?: number | undefined;
  /** The tick from which the seat may press again; 0 before its first press. */
  readyTick: number;
}

/** By button, then by seat; only a pair some rule or press changed is present. */
const buttons = defineWorldSingleton<{ held: Map<number, Map<number, SeatButton>> }>(
  'Buttons',
  'players',
  () => ({ held: new Map() }),
);

export const Buttons = buttons.component;

export function seatButton(
  world: World,
  button: number,
  player: number,
): DeepReadonly<SeatButton> | undefined {
  return buttons.read(world).held.get(button)?.get(player);
}

/** Change how `player` holds `button`, from unlocked, ready and shown as `shownAtStart` says where no
 *  rule or press touched it yet. */
export function writeSeatButton(
  world: World,
  button: number,
  player: number,
  shownAtStart: boolean,
  apply: (state: SeatButton) => void,
): void {
  buttons.write(world, (table) => {
    let seats = table.held.get(button);
    if (seats === undefined) {
      seats = new Map();
      table.held.set(button, seats);
    }
    let state = seats.get(player);
    if (state === undefined) {
      state = { shown: shownAtStart, locked: false, readyTick: 0 };
      seats.set(player, state);
    }
    apply(state);
  });
}

/** Drop what `player` holds of `button`, back to how the button starts. */
export function forgetSeatButton(world: World, button: number, player: number): void {
  buttons.write(world, (table) => {
    const seats = table.held.get(button);
    if (seats === undefined) return;
    seats.delete(player);
    if (seats.size === 0) table.held.delete(button);
  });
}
