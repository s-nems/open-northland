import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  ComputerColony,
  Female,
  JobAssignment,
  Marriage,
} from '../../../../src/components/index.js';
import { everySettlerOf } from '../../../../src/systems/ai-shared/home-roster.js';
import {
  boardOrders,
  pickParty,
  spareMen,
  sparePartyMen,
} from '../../../../src/systems/computer-player/colony/party.js';
import { minutesToTicks } from '../../../../src/systems/computer-player/game-phase.js';
import { blankColony, colonyWorld, mooredShip, stepUntil } from '../../../fixtures/colony-islands.js';
import { ctxOf } from '../../../fixtures/context.js';
import { SEAT } from '../support.js';

const MARRIED_BY_TICKS = minutesToTicks(5);

/** A half-cell column on the island east of the strait. */
const EAST_SHORE_NODE_X = 200;

describe('a colony party', () => {
  it('sails a wife with her husband, and a husband alone leaves the home to his family', () => {
    const sim = colonyWorld();
    const ctx = ctxOf(sim);
    const land = ctx.terrain?.componentOf(ctx.terrain.nodeAtClamped(60, 60)) ?? -1;
    stepUntil(sim, MARRIED_BY_TICKS, () => {
      return everySettlerOf(sim.world, SEAT).every(
        (e) => !sim.world.has(e, Female) || sim.world.has(e, Marriage),
      );
    });
    const party = pickParty(sim.world, ctxOf(sim), SEAT, land);
    const sailing = new Set(party);
    const wives = party.filter((e) => sim.world.has(e, Female));
    expect(wives.length).toBeGreaterThan(0);
    for (const wife of wives) expect(sailing.has(sim.world.get(wife, Marriage).spouse)).toBe(true);
    const orders = boardOrders(sim.world, party, mooredShip(sim));
    const gaveUp = new Set(orders.flatMap((c) => (c.kind === 'unassignHouse' ? [c.entity] : [])));
    for (const e of party) {
      const spouse = sim.world.tryGet(e, Marriage)?.spouse;
      expect(gaveUp.has(e)).toBe(spouse === undefined || sailing.has(spouse));
    }
  });

  it('takes the men first and skips the married partner of nobody it takes', () => {
    const sim = colonyWorld();
    const ctx = ctxOf(sim);
    const land = ctx.terrain?.componentOf(ctx.terrain.nodeAtClamped(60, 60)) ?? -1;
    const party = pickParty(sim.world, ctx, SEAT, land);
    expect(party.length).toBeGreaterThanOrEqual(10);
    expect(party.every((e) => !sim.world.has(e, Marriage))).toBe(true);
    const ship = mooredShip(sim);
    const orders = boardOrders(sim.world, party, ship);
    expect(orders.filter((c) => c.kind === 'attachToVehicle')).toHaveLength(party.length);
  });
});

describe("a colony's spare men", () => {
  it('leave out a jobless man a route has chosen as its trader, until the route lets him go', () => {
    const sim = colonyWorld();
    const ctx = ctxOf(sim);
    const land = ctx.terrain?.componentOf(ctx.terrain.nodeAtClamped(60, 60)) ?? -1;
    const across = ctx.terrain?.componentOf(ctx.terrain.nodeAtClamped(EAST_SHORE_NODE_X, 60)) ?? -1;
    const carrier = aiControlEntity(sim.world, SEAT);
    const trader = sparePartyMen(sim.world, ctx, SEAT, land).find((e) => !sim.world.has(e, JobAssignment));
    if (carrier === null || trader === undefined) throw new Error('setup: no AI seat or jobless spare man');
    const route = { trader, chosen: sim.tick, ship: null, hull: 0, load: 0, behindSince: null };
    sim.world.add(carrier, ComputerColony, {
      colonies: [blankColony(across, { route })],
      rejected: [],
      retryAt: 0,
    });
    expect(spareMen(sim.world, ctx, SEAT)).not.toContain(trader);
    expect(sparePartyMen(sim.world, ctx, SEAT, land)).not.toContain(trader);
    const held = sim.world.mut(carrier, ComputerColony).colonies[0]?.route;
    if (held === null || held === undefined) throw new Error('setup: no route');
    held.trader = null;
    expect(sparePartyMen(sim.world, ctx, SEAT, land)).toContain(trader);
  });
});
