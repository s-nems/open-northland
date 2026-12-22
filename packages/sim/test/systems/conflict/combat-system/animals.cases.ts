import { describe, expect, it } from 'vitest';
import {
  Anger,
  addCurrentAtomic,
  CurrentAtomic,
  Engagement,
  Health,
  HerdMember,
  MoveGoal,
  Owner,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import { atomicSystem, combatSystem } from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';
import { fixtureTick, nextTickCtxOf } from '../../../fixtures/context.js';

import {
  ATTACK_ATOMIC,
  BEAR,
  BEES,
  BOAR,
  COW,
  ctxOf,
  DEER,
  FRANK,
  fighterAt,
  fighterAtNode,
  grassMap,
  HUNTER,
  VIKING,
  WOLVES,
  WOODCUTTER,
} from './support.js';

describe('combatSystem - civ-vs-animal aggression (animaltypes.ini)', () => {
  it('an AGGRESSIVE animal attacks a nearby civilization (the unprovoked aggression drive)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const bear = fighterAt(sim, 0, 0, BEAR, null); // aggressive animal - drives an attack
    const viking = fighterAt(sim, 1, 0, VIKING, WOODCUTTER); // a settler within range

    combatSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(bear, CurrentAtomic);
    expect(atomic.atomicId).toBe(ATTACK_ATOMIC);
    expect(atomic.duration).toBe(4); // bear setatomic 81 -> bear_attack length 4
    expect(atomic.effect).toEqual({ kind: 'attack', target: viking, damage: 40, maxRange: 2 }); // test_bearfist damage["0"]
  });

  it('a PASSIVE animal (a record with no aggression flags) neither attacks nor is attacked', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const wolf = fighterAt(sim, 1, 0, WOLVES, null); // armed by its tribe, but NOT aggressive

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(viking, CurrentAtomic)).toBe(false); // the civ leaves a passive animal alone
    expect(sim.world.has(wolf, CurrentAtomic)).toBe(false); // a passive animal picks no fight
  });

  it('a cannotBeAttacked animal (decorative fauna) is exempt from a civilization attacking it', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    fighterAt(sim, 1, 0, BEES, null); // a bee - aggressive in the record, but cannotBeAttacked

    combatSystem(sim.world, ctxOf(sim));

    // The bee carries `cannotBeAttacked`, so the civ cannot target it (no swing), even though it is adjacent.
    expect(sim.world.has(viking, CurrentAtomic)).toBe(false);
  });

  it('two animals do NOT fight each other (no inter-species wildlife aggression)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const bear = fighterAt(sim, 0, 0, BEAR, null); // aggressive
    fighterAt(sim, 1, 0, WOLVES, null); // another animal, adjacent

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(bear, CurrentAtomic)).toBe(false); // an animal does not war on another animal
  });

  it('a wild aggressive animal can attack claimed livestock', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const bear = fighterAt(sim, 0, 0, BEAR, null);
    const cow = fighterAt(sim, 1, 0, COW, null);
    sim.world.add(cow, Owner, { player: 0 });

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(bear, CurrentAtomic).effect).toMatchObject({ kind: 'attack', target: cow });
  });
});

describe('combatSystem - hostile-animal advance', () => {
  it('an aggressive animal leaves a civ beyond its aggro radius alone (no map-wide hunt)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(16, 1) });
    const bear = fighterAt(sim, 0, 0, BEAR, null);
    fighterAt(sim, 11, 0, VIKING, WOODCUTTER); // 22 nodes - past the 20-point search circle

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(bear, CurrentAtomic)).toBe(false);
    expect(sim.world.has(bear, Engagement)).toBe(false);
    expect(sim.world.has(bear, MoveGoal)).toBe(false);
  });

  it('followers join the leader target and do not acquire independently when separated', () => {
    const near = new Simulation({ seed: 1, content: testContent(), map: grassMap(24, 1) });
    const leader = fighterAt(near, 4, 0, BEAR, null);
    const follower = fighterAt(near, 3, 0, BEAR, null);
    near.world.add(follower, HerdMember, { leader });
    const leaderTarget = fighterAt(near, 5, 0, VIKING, WOODCUTTER);
    fighterAt(near, 2, 0, FRANK, WOODCUTTER); // nearer the follower, but the leader picks its own neighbour
    combatSystem(near.world, ctxOf(near));
    expect(near.world.get(follower, Engagement).target).toBe(leaderTarget);

    const far = new Simulation({ seed: 1, content: testContent(), map: grassMap(24, 1) });
    const strayed = fighterAt(far, 0, 0, BEAR, null);
    const farLeader = fighterAt(far, 21, 0, BEAR, null); // 42 points from strayed
    far.world.add(strayed, HerdMember, { leader: farLeader });
    fighterAt(far, 1, 0, VIKING, WOODCUTTER);
    combatSystem(far.world, ctxOf(far));
    expect(far.world.has(strayed, Engagement)).toBe(false);
  });

  it('a follower keeps its own live opponent until it is gone, then takes the leader target', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    const leader = fighterAt(sim, 4, 0, BEAR, null);
    const follower = fighterAt(sim, 3, 0, BEAR, null);
    sim.world.add(follower, HerdMember, { leader });
    const own = fighterAt(sim, 2, 0, FRANK, WOODCUTTER);
    const leaderTarget = fighterAt(sim, 5, 0, VIKING, WOODCUTTER);
    sim.world.add(follower, Engagement, { target: own, repathAt: 0 });
    combatSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(leader, CurrentAtomic).effect).toMatchObject({ target: leaderTarget });
    expect(sim.world.get(follower, CurrentAtomic).effect).toMatchObject({ target: own });

    sim.world.mut(own, Health).hitpoints = 0;
    sim.world.remove(follower, CurrentAtomic);
    combatSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(follower, Engagement).target).toBe(leaderTarget);
  });

  it('a passive follower within the leader distance takes up its attacking leader target', () => {
    // Deer that keep herds: a passive follower runs no search of its own, so only the leader's attack
    // brings it into the fight. Cells 2 points apart on a row: 10 cells = 20 points.
    const LEADER_DISTANCE_POINTS = 20;
    const base = testContent();
    const content = {
      ...base,
      animals: base.animals.map((a) =>
        a.tribeType === DEER
          ? { ...a, maximumGroupSize: 3, maximumLeaderDistance: LEADER_DISTANCE_POINTS }
          : a,
      ),
    };
    const sim = new Simulation({ seed: 1, content, map: grassMap(40, 1) });
    const leader = fighterAt(sim, 12, 0, DEER, null);
    const near = fighterAt(sim, 3, 0, DEER, null);
    const far = fighterAt(sim, 1, 0, DEER, null);
    const target = fighterAt(sim, 14, 0, VIKING, WOODCUTTER);
    sim.world.add(leader, HerdMember, { leader });
    sim.world.add(near, HerdMember, { leader });
    sim.world.add(far, HerdMember, { leader });
    sim.world.add(leader, Engagement, { target, repathAt: 0 });

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(near, Engagement).target).toBe(target);
    expect(sim.world.has(far, Engagement)).toBe(false);
  });

  it('an animal whose nearest contact node is taken heads for the nearest free one, however far', () => {
    // Half-cell nodes: one row of grass in water. Another bear already holds the contact node east of the
    // victim nearest the tested bear; the free one past it lies beyond the contact draw. A bear's body
    // blocks no node, so it takes the free one rather than walk onto the taken one.
    const WIDTH = 40;
    const HEIGHT = 5;
    const ROW = 2;
    const VICTIM = 20;
    const FREE = VICTIM + 1;
    const HELD = VICTIM + 2;
    const HOLDER = VICTIM + 3;
    const CHASER = VICTIM + 7;
    const GRASS = 0;
    const WATER = 1;
    const typeIds = Array.from({ length: WIDTH * HEIGHT }, (_, i) =>
      Math.floor(i / WIDTH) === ROW ? GRASS : WATER,
    );
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: { resolution: 'half-cell', width: WIDTH, height: HEIGHT, typeIds },
    });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('fixture: the scene needs a map');
    const victim = fighterAtNode(sim, VICTIM, ROW, VIKING, WOODCUTTER);
    const holder = fighterAtNode(sim, HOLDER, ROW, BEAR, null);
    sim.world.add(holder, Engagement, { target: victim, repathAt: 0 });
    sim.world.add(holder, MoveGoal, { cell: terrain.nodeAt(HELD, ROW) });
    const bear = fighterAtNode(sim, CHASER, ROW, BEAR, null);

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(holder, MoveGoal).cell).toBe(terrain.nodeAt(HELD, ROW));
    expect(sim.world.get(bear, MoveGoal).cell).toBe(terrain.nodeAt(FREE, ROW));
  });

  it('the chase closes the loop: the ambushing animal reaches its victim and draws blood', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    fighterAt(sim, 0, 0, BEAR, null);
    const viking = fighterAt(sim, 3, 0, VIKING, WOODCUTTER);

    // Full ticks (pathfinding + movement + combat + atomic): the bear walks its ~2-cell approach at the
    // source-default animal pace (18 ticks/cell) and lands at least one test_bearfist hit.
    for (let i = 0; i < 120 && sim.world.get(viking, Health).hitpoints >= 1000; i++) sim.step();

    expect(sim.world.get(viking, Health).hitpoints).toBeLessThan(1000);
  });
});

describe('combatSystem - provoked anger (getAngry/angryGameTime)', () => {
  /**
   * Land one completed `attack` of `damage` on `target` via the real AtomicSystem (the provocation
   * point): give `attacker` a 1-tick `attack` CurrentAtomic at it and run `atomicSystem` once. This
   * drains the target's Health AND, for a provokable animal, stamps the `Anger` timer.
   */
  function strike(sim: Simulation, attacker: Entity, target: Entity, damage: number): void {
    addCurrentAtomic(sim.world, attacker, {
      atomicId: ATTACK_ATOMIC,
      duration: 1,
      effect: { kind: 'attack', target, damage },
      targetEntity: target,
      targetTile: null,
    });
    atomicSystem(sim.world, nextTickCtxOf(sim));
  }

  it('a LAPSED anger timer reverts the boar to passive and is reaped on the attacker pass', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const boar = fighterAt(sim, 1, 0, BOAR, null, 1000);
    sim.world.add(boar, Anger, { until: sim.tick }); // already expired (until == current tick)

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(boar, CurrentAtomic)).toBe(false); // cooled off - no longer attacks
    expect(sim.world.has(boar, Anger)).toBe(false); // the stale timer was reaped on the attacker scan
    expect(sim.world.has(viking, CurrentAtomic)).toBe(false); // a lapsed boar is no longer a target either
  });

  it('a re-strike refreshes the anger timer (latest provocation extends hostility)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const boar = fighterAt(sim, 1, 0, BOAR, null, 1000);
    sim.world.add(boar, Anger, { until: sim.tick + 3 }); // an older, nearly-spent timer

    strike(sim, viking, boar, 50); // struck again at the current tick

    // Refreshed to tick+10 (the new provocation), not left at the older tick+3.
    expect(sim.world.get(boar, Anger).until).toBe(fixtureTick(sim) + 10);
  });

  it('a non-provokable animal (wolf, a record without getAngry) gets no Anger when struck', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const wolf = fighterAt(sim, 1, 0, WOLVES, null, 1000); // passive, NOT getAngry

    strike(sim, viking, wolf, 50);

    expect(sim.world.get(wolf, Health).hitpoints).toBe(950); // the hit landed
    expect(sim.world.has(wolf, Anger)).toBe(false); // but a non-getAngry animal is never provoked
  });

  it('a HUNTER strike on catchable getAngry prey (a deer) provokes it - the provocation SOURCE', () => {
    // The end-to-end point of the hunter slice: a hunter, not a test or an aggressive animal, is what
    // FIRST provokes a passive getAngry animal. Run the REAL step() schedule so combatSystem picks the
    // target, atomicSystem lands the hit + stamps Anger, and the deer fights back.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hunter = fighterAt(sim, 0, 0, VIKING, HUNTER, 1000);
    // 3 nodes away - inside the bow band (minRange 3) AND inside the deer's antler reach (maxRange 3),
    // so the hunter can fire and the provoked deer can strike back at this distance.
    const deer = fighterAtNode(sim, 3, 0, DEER, null, 1000); // catchable + getAngry, passive until struck

    // combatSystem runs after atomicSystem, so the hunter's swing (started tick 1) completes on tick 5
    // - the provoking hit (drains HP, stamps Anger). Run 5 ticks for it to land.
    for (let i = 0; i < 5; i++) sim.step();
    expect(sim.world.get(deer, Health).hitpoints).toBeLessThan(1000); // the hunter's strike landed
    expect(sim.world.has(deer, Anger)).toBe(true); // the strike PROVOKED the deer (the provocation source)

    // Now provoked, the deer fights the hunter back: run more ticks for its retaliating swing to land.
    for (let i = 0; i < 6; i++) sim.step();
    expect(sim.world.get(hunter, Health).hitpoints).toBeLessThan(1000); // the provoked deer struck back
  });
});
