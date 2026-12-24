import type { OrderAnswer } from '@open-northland/audio';
import type { SessionDriver } from '@open-northland/lockstep';
import { adminCommand, type Entity, type PlayerCommand, playerCommand } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { createSeatOrders } from '../../../../src/view/runtime/seat/orders.js';

const SEAT = 2;
const settler = 5 as Entity;
const march: PlayerCommand = {
  kind: 'attackMoveUnitGroup',
  members: [{ entity: settler, x: 4, y: 4 }],
};
const playOn = { kind: 'continueMatch', player: SEAT } as const;

function ordersOf(
  over: { sharedClock?: boolean; replayPlayback?: boolean; refusesOrder?: () => boolean } = {},
) {
  let refused = false;
  const submitted: unknown[] = [];
  const heard: unknown[] = [];
  const orders = createSeatOrders({
    driver: { submit: (command: unknown) => void submitted.push(command) } as Pick<SessionDriver, 'submit'>,
    seat: { player: SEAT, readOnly: () => refused },
    sharedClock: false,
    replayPlayback: false,
    sound: {
      cue: (cue) => void heard.push(cue),
      respond: (answer: OrderAnswer) => void heard.push(answer),
    },
    ...over,
  });
  return { orders, submitted, heard, refuse: () => (refused = true) };
}

it("submits an order as the seat's own and lets the ordered answer", () => {
  const { orders, submitted, heard } = ordersOf();
  orders.player(march);
  expect(submitted).toEqual([playerCommand(SEAT, march)]);
  expect(heard).toEqual([{ members: [settler] }]);
});

it('sounds the refusal of a seat that may give no orders, submitting nothing', () => {
  const { orders, submitted, heard, refuse } = ordersOf();
  refuse();
  orders.player(march);
  expect([submitted, heard]).toEqual([[], ['fail']]);
});

it('submits nothing while the session takes no orders', () => {
  const { orders, submitted, heard } = ordersOf({ refusesOrder: () => true });
  orders.player(march);
  expect([submitted, heard]).toEqual([[], ['fail']]);
});

it('keeps a command of the game itself out of a room and a playback', () => {
  const local = ordersOf();
  local.orders.trusted(playOn);
  expect(local.submitted).toEqual([adminCommand(playOn)]);
  for (const session of [{ sharedClock: true }, { replayPlayback: true }]) {
    const { orders, submitted } = ordersOf(session);
    orders.trusted(playOn);
    expect(submitted).toEqual([]);
  }
});
