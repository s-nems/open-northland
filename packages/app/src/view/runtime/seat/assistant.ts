import type { PlayerCommand } from '@open-northland/sim';
import { assistantShortagesOf } from '@open-northland/world/game/assistant-shortages';
import type { SessionHost } from '@open-northland/world/session/index';
import type { AssistantSource } from '../../../hud/dom/assistant-window/index.js';
import { seatBookingsOf } from '../../assistant/bookings.js';
import { assistantCountersSeam } from '../../assistant/counters.js';
import { assistantArmorSeam, assistantWeaponSeam } from '../../assistant/gear-lines.js';
import { assistantGrantsSeam } from '../../assistant/grants.js';
import { memoBySnapshot } from '../../projections/index.js';
import type { LocalSeat } from './local-seat.js';

/** What the assistant window reads and orders for the watched seat. */
export function createSeatAssistant(
  deps: Pick<AssistantSource, 'tooltip' | 'paintGood'> & {
    readonly host: SessionHost;
    readonly seat: LocalSeat;
    readonly submit: (command: PlayerCommand) => void;
  },
): AssistantSource {
  const { host, seat, submit, tooltip, paintGood } = deps;
  const { viewer } = seat;
  // Asked at each press: a defeated seat that plays on gets its orders back.
  const writable = (): boolean => !seat.readOnly();
  const bookingsFor = memoBySnapshot(
    (snapshot) => seatBookingsOf(snapshot, viewer.seat()),
    () => viewer.version(),
  );
  return {
    counters: assistantCountersSeam(host, viewer.seat, submit, writable),
    switches: assistantGrantsSeam(host, host.content, viewer.seat, submit, writable),
    weapons: assistantWeaponSeam(host, viewer.seat, submit, writable),
    armor: assistantArmorSeam(host, viewer.seat, submit, writable),
    bookings: () => bookingsFor(host.snapshot()),
    shortages: () => assistantShortagesOf(host.snapshot(), host.content, viewer.seat()),
    access: () => (viewer.seat() === null ? 'noSeat' : seat.readOnly() ? 'watching' : 'control'),
    tooltip,
    paintGood,
  };
}
