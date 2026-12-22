import { messages } from '@open-northland/i18n';
import type { ObserverSeatEntry } from '@open-northland/world/game/match/observer-seats';
import { expect, it } from 'vitest';
import { createLocalSeat } from '../../../../src/view/runtime/seat/local-seat.js';

const OWN = 1;
const OTHER = 3;

function seated(over: { observer?: boolean; observerSeats?: readonly ObserverSeatEntry[] } = {}) {
  let refused = false;
  const seat = createLocalSeat({
    host: {
      fogView: () => null,
      sharedFogView: () => null,
      fogMode: () => 0,
      seatOrdersRefused: () => refused,
    },
    player: OWN,
    observer: over.observer === true,
    observerSeats: over.observerSeats,
    mapSize: { width: 10, height: 10 },
  });
  return { seat, defeat: () => (refused = true) };
}

const WATCHABLE = [OWN, OTHER].map((player) => ({ player })) as unknown as readonly ObserverSeatEntry[];

it('refuses the orders of a defeated seat, which still sees its own world', () => {
  const { seat, defeat } = seated();
  expect([seat.readOnly(), seat.ordersRefusal()]).toEqual([false, null]);
  defeat();
  expect([seat.readOnly(), seat.ordersRefusal()]).toEqual([true, messages().hud.ordersRefusedDefeated]);
  expect([seat.watching(), seat.viewer.seat()]).toEqual([false, OWN]);
});

it("turns a room's player into a watcher of every seat, whose own seat answers the reads that need one", () => {
  const { seat } = seated({ observerSeats: WATCHABLE });
  seat.watch(OTHER);
  expect([seat.viewer.seat(), seat.watching()]).toEqual([OWN, false]);
  seat.startWatching();
  expect([seat.viewer.seat(), seat.viewer.sharedSight(), seat.viewerPlayer()]).toEqual([null, true, OWN]);
  expect([seat.readOnly(), seat.ordersRefusal()]).toEqual([true, messages().hud.ordersRefusedWatching]);
  seat.watch(OTHER);
  expect(seat.viewerPlayer()).toBe(OTHER);
});

it('keeps a watcher without a picker on the seat it follows', () => {
  const { seat } = seated({ observer: true });
  expect([seat.switchable, seat.viewer.seat(), seat.readOnly()]).toEqual([null, OWN, true]);
});
