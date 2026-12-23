import { describe, expect, it } from 'vitest';
import { Owner, Resource, Settler } from '../../../../src/components/index.js';
import { positionOfNode, Simulation } from '../../../../src/index.js';
import {
  DEFAULT_BUILD_ORDER,
  scoutModule,
  signpostLatticeOffset,
} from '../../../../src/systems/computer-player/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  BUILDER,
  collectModule,
  ctxOf,
  HQ_TYPE,
  placeAnimal,
  placeHq,
  plantPost,
  SCOUT,
  SEAT,
  VIKING,
  wallOver,
} from '../support.js';

/** The scout's second duty: walking into nearby un-owned livestock so contact claims it. */

const guideBuild = scoutModule(DEFAULT_BUILD_ORDER);

/** A lobby peace still holding through every decision these cases run. */
const PEACE_UNTIL = 1000;

describe('scout module (guideBuild) - the livestock round-up', () => {
  const CENTER = { x: 128, y: 128 };
  /** Where the scout stands: north of the HQ within his home radius, so with nothing to do he stays put,
   *  and as far from an animal east of the centre as from its twin west of it. */
  const SCOUT_AT = { x: CENTER.x, y: CENTER.y - 10 };

  /** A seat whose always-wanted lattice already stands, so the scout has dropped to its round-up. The map
   *  reaches past the catch radius east of the base. */
  function tiledSim(): Simulation {
    const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(512, 256) });
    placeHq(sim, CENTER.x, CENTER.y);
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: SCOUT, ...SCOUT_AT, tribe: VIKING, owner: SEAT });
    sim.step();
    plantPost(sim, positionOfNode(CENTER.x, CENTER.y));
    for (const [q, r] of [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ] as const) {
      const o = signpostLatticeOffset(q, r);
      plantPost(sim, positionOfNode(CENTER.x + o.dx, CENTER.y + o.dy));
    }
    return sim;
  }

  it('walks the scout into the nearest un-owned animal in range, its own stock aside', () => {
    const sim = tiledSim();
    placeAnimal(sim, CENTER.x + 4, CENTER.y, SEAT); // already claimed - no heart to change
    placeAnimal(sim, CENTER.x + 20, CENTER.y);
    const near = placeAnimal(sim, CENTER.x + 10, CENTER.y);

    expect([...guideBuild.run(sim.world, ctxOf(sim), SEAT)][0]).toMatchObject({
      kind: 'claimAnimal',
      animal: near,
    });
    expect(sim.world.has(near, Owner)).toBe(false); // contact does the claiming, not the module
  });

  it('skips an animal sealed away from the settlement, and retires the scout for it', () => {
    // Without the sealed-pocket veto the unreachable animal wins the pick every decision: the walk
    // fails, the order clears, and `hasScoutWork` pins a man as a scout for the rest of the game.
    const sim = tiledSim();
    const pen = { x: CENTER.x + 10, y: CENTER.y };
    const walls: { x: number; y: number }[] = [];
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== 3) continue;
        walls.push({ x: pen.x + dx, y: pen.y + dy });
      }
    }
    wallOver(sim, walls);
    // The wall is a wood resource; drained, so the lattice reaches out along no corridor to it.
    for (const e of sim.world.query(Resource)) sim.world.mut(e, Resource).remaining = 0;
    placeAnimal(sim, pen.x, pen.y);

    expect([...guideBuild.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
    const scout = [...sim.world.query(Settler)].find((e) => sim.world.get(e, Settler).jobType === SCOUT);
    expect(
      [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter(
        (c) => c.kind === 'setJob' && c.entity === scout,
      ),
    ).toEqual([{ kind: 'setJob', entity: scout, jobType: BUILDER }]);
  });

  it("skips an animal on a peace partner's ground, whose walk the peace refuses every decision", () => {
    const partner = SEAT + 1;
    const partnerHq = { x: CENTER.x + 40, y: CENTER.y };
    const sim = tiledSim();
    sim.enqueueSetup({ kind: 'setPeaceTime', untilTick: PEACE_UNTIL, players: [SEAT, partner] });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      ...partnerHq,
      owner: partner,
      force: true,
    });
    sim.step();
    placeAnimal(sim, partnerHq.x - 4, partnerHq.y);
    const free = placeAnimal(sim, CENTER.x - 50, CENTER.y);

    expect([...guideBuild.run(sim.world, ctxOf(sim), SEAT)][0]).toMatchObject({
      kind: 'claimAnimal',
      animal: free,
    });
  });

  it('never counts the claimed herd as manpower', () => {
    // The regression the round-up makes reachable: an animal is an owned `Settler` with no trade and
    // no `Age`, so it reads as an adult civilian. Left in, the allocator drafts the cow it just
    // claimed - as a builder, a garrison recruit, or a `BUILDER_CAP` seat - and `setSettlerJob` puts
    // the trade into its animal tribe's alive-job set, which the tech gate reads.
    const sim = tiledSim();
    const cow = placeAnimal(sim, CENTER.x + 2, CENTER.y, SEAT);
    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(commands.filter((c) => 'entity' in c && c.entity === cow)).toEqual([]);
  });
});
