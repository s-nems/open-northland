import { describe, expect, it } from 'vitest';
import { aiControlEntity, SeatRoom, type SeatRoomState } from '../../../../../src/components/index.js';
import type { Simulation } from '../../../../../src/index.js';
import { nextRoomReviewTick } from '../../../../../src/systems/computer-player/build-order/ground/room.js';
import type { BuildOrderEntry } from '../../../../../src/systems/computer-player/build-order/order/entries.js';
import { roomReviewModule } from '../../../../../src/systems/computer-player/index.js';
import { placing } from '../../../../fixtures/buildings.js';
import { BARRACKS_AND_HOME_END, contextOf, HQ, island, LONG_END } from '../../../../fixtures/island-strip.js';
import { BARRACKS_TYPE, oneLine, SEAT, VIKING } from '../../support.js';

/** A node in the middle of the long strip, where a barracks takes room off it. */
const STRIP_MIDDLE_X = 38;

const HELD = { kind: 'tick', tick: Number.MAX_SAFE_INTEGER } as const;
const HELD_HOME: BuildOrderEntry = { kind: 'place', building: 'home_level_00', count: 1, holdUntil: HELD };

function roomOf(sim: Simulation): SeatRoomState {
  const carrier = aiControlEntity(sim.world, SEAT);
  const room = carrier === null ? undefined : sim.world.tryGet(carrier, SeatRoom);
  if (room === undefined) throw new Error('expected the seat room');
  return { ...room };
}

describe('seat room', () => {
  it('measures the home zones free on the land, more on more land, again only at its review', () => {
    const review = (sim: Simulation, tick = contextOf(sim).tick) =>
      roomReviewModule(oneLine([HELD_HOME])).run(sim.world, { ...contextOf(sim), tick }, SEAT);
    const long = island(LONG_END, []);
    review(long);
    const short = island(BARRACKS_AND_HOME_END, []);
    review(short);
    expect(roomOf(short).freeZones).toBeGreaterThan(0);
    expect(roomOf(long).freeZones).toBeGreaterThan(roomOf(short).freeZones);

    const measured = roomOf(long);
    // A building on the strip takes room, seen at the next review and not before.
    long.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(long.content, BARRACKS_TYPE, VIKING),
      x: STRIP_MIDDLE_X,
      y: HQ.y,
      owner: SEAT,
      force: true,
    });
    long.step();
    review(long);
    expect(roomOf(long)).toEqual(measured);
    expect(measured.reviewTick).toBe(nextRoomReviewTick(contextOf(long).tick, SEAT));
    review(long, measured.reviewTick);
    expect(roomOf(long).freeZones).toBeLessThan(measured.freeZones);
  });
});
