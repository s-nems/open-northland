import type { SoundDriver } from '@open-northland/audio';
import type { SessionDriver } from '@open-northland/lockstep';
import { adminCommand, type Command, type PlayerCommand, playerCommand } from '@open-northland/sim';
import { orderAnswerOf } from '../order-answer.js';
import type { LocalSeat } from './local-seat.js';

/** How the client's commands reach the session. */
export interface SeatOrders {
  /** An order of the seat's own; one that may give none hears the refusal. */
  player(command: PlayerCommand): void;
  /** A command of the game itself, such as playing on after a win. It has no wire: a shared session drops
   *  it rather than hand it to the relay, and a playback refuses it whole, since its recording alone
   *  decides what applies and a submitted one would crash the session's clock. */
  trusted(command: Command): void;
}

export function createSeatOrders(deps: {
  readonly driver: Pick<SessionDriver, 'submit'>;
  readonly seat: Pick<LocalSeat, 'player' | 'readOnly'>;
  readonly sharedClock: boolean;
  readonly replayPlayback: boolean;
  readonly sound: Pick<SoundDriver, 'cue' | 'respond'> | null;
  /** Whether the session takes no orders for now, having told the player. */
  readonly refusesOrder?: (() => boolean) | undefined;
}): SeatOrders {
  const { driver, seat, sound } = deps;
  const takesTrusted = !deps.sharedClock && !deps.replayPlayback;
  return {
    player(command) {
      if (seat.readOnly() || deps.refusesOrder?.() === true) {
        sound?.cue('fail');
        return;
      }
      driver.submit(playerCommand(seat.player, command));
      // The ordered settlers answer at once, as in the original, whatever the sim then makes of the order.
      const answer = orderAnswerOf(command);
      if (answer !== null) sound?.respond(answer);
    },
    trusted(command) {
      if (takesTrusted) driver.submit(adminCommand(command));
    },
  };
}
