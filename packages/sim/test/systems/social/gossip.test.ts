import { hexDistanceBetween, MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Chat,
  ChatCooldown,
  CurrentAtomic,
  IdleSince,
  MoveGoal,
  NeedOrder,
  Owner,
  PlayerOrder,
  Position,
  removeCurrentAtomic,
  setMissionBehaviour,
  setNeedsEnabled,
  setSettlerJob,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { type Fixed, fx, ONE, Simulation } from '../../../src/index.js';
import { nodeOfPosition, nodesAdjacent, positionOfNode } from '../../../src/nav/halfcell.js';
import {
  CHAT_COOLDOWN_TICKS,
  gossipSystem,
  idleChatWarmupTicks,
  plannerSystem,
} from '../../../src/systems/index.js';
import { settlerIdentity } from '../../../src/systems/readviews/index.js';
import { IDLE_REPLAN_PERIOD_TICKS } from '../../../src/systems/settlers/planner/idle-replan.js';
import { testContent } from '../../fixtures/content.js';
import { idleReplanTick } from '../../fixtures/idle-replan.js';
import {
  ctxOf,
  grassMap,
  justAbove,
  NEED_DRIVE_THRESHOLD,
  needsSettlerAt,
  treeAt,
} from '../../fixtures/needs.js';
import { needsOf, setNeeds } from '../../fixtures/settler.js';
import { waterColumnMap } from '../../fixtures/terrain.js';

/**
 * Tests for the GOSSIP drive - the company need's self-satisfying loop: a lonely settler pairs up with
 * another, the pair stands adjacent and alternates the talk/listen atomics (14/15, `logicdefines.inc`),
 * and the clips' channel-3 pulses refill `enjoyment`. Soldiers are excluded (the original's
 * `jobtypes.ini` soldier `forbidatomic 13/14/15`); the fixture talk/listen clips carry the original's
 * 5×800 pulse shape compressed to 20 ticks (fixtures/content/societies.ts).
 */

const TALK = 14;
const LISTEN = 15;
const PLAYER = 1;
const SOLDIER_JOB = 31; // soldier_unarmed - isFighterJob band start
const LONELY: Fixed = justAbove(NEED_DRIVE_THRESHOLD); // over the drive threshold every need fires at
const EMPTY: Fixed = ONE; // a company bar run dry
/** Short of company, not yet lonely: the band of the passing chat. */
const WANTING: Fixed = fx.div(fx.fromInt(6), fx.fromInt(10));
const FULL: Fixed = fx.fromInt(0);
const MILD: Fixed = fx.div(ONE, fx.fromInt(2)); // half a bar - idle-chat eligible, seek-quiet

function owned(sim: Simulation, e: Entity): Entity {
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

/** An owned settler that has already stood idle long enough to chat. */
function gossiper(sim: Simulation, x: number, y: number, enjoyment: Fixed): Entity {
  const e = freshIdler(sim, x, y, enjoyment);
  const warmup = idleChatWarmupTicks(sim.content, settlerIdentity(sim.world, sim.content, e));
  sim.world.add(e, IdleSince, { since: sim.tick - warmup });
  return e;
}

/** An owned settler that has only just fallen idle. */
function freshIdler(sim: Simulation, x: number, y: number, enjoyment: Fixed): Entity {
  return owned(sim, needsSettlerAt(sim, x, y, { enjoyment }));
}

/** A gossiper standing half a cell east of cell `x` - the lattice node beside a cell-anchored partner
 *  (partner searches start at ring 1, so a pair never forms on a single shared node). */
function gossiperBeside(sim: Simulation, x: number, y: number, enjoyment: Fixed): Entity {
  const e = gossiper(sim, x, y, enjoyment);
  sim.world.mut(e, Position).x = fx.add(fx.fromInt(x), fx.div(ONE, fx.fromInt(2)));
  return e;
}

/** Step until the seeker speaks its first round, then where the pair stands: on neighbouring nodes, and
 *  whether on one shared node. */
function talkingNodes(
  sim: Simulation,
  seeker: Entity,
  partner: Entity,
): { beside: boolean; shared: boolean } {
  for (let i = 0; i < 300 && sim.world.tryGet(seeker, CurrentAtomic)?.atomicId !== TALK; i++) sim.step();
  expect(sim.world.get(seeker, CurrentAtomic).atomicId).toBe(TALK);
  const ps = sim.world.get(seeker, Position);
  const pp = sim.world.get(partner, Position);
  const ns = nodeOfPosition(ps.x, ps.y);
  const np = nodeOfPosition(pp.x, pp.y);
  return {
    beside: hexDistanceBetween(ns.hx, ns.hy, np.hx, np.hy) <= 1,
    shared: ns.hx === np.hx && ns.hy === np.hy,
  };
}

describe('gossip initiation (planner rungs)', () => {
  it('a lonely worker leaves its work to chat with a nearby idle settler', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const lonely = gossiper(sim, 1, 0, LONELY);
    const idler = gossiper(sim, 3, 0, fx.fromInt(0));
    treeAt(sim, 6, 0); // work exists, but company outranks it at the seek threshold

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(lonely, Chat)).toMatchObject({ partner: idler, seeker: true });
    expect(sim.world.get(idler, Chat)).toMatchObject({ partner: lonely, seeker: false });
  });

  it('a settler across a river is as far away as the walk round it', () => {
    const RIVER_COLUMN = 2;
    const pairAcross = (rows: number): { sim: Simulation; lonely: Entity } => {
      const sim = new Simulation({
        seed: 1,
        content: testContent(),
        map: waterColumnMap(8, rows, RIVER_COLUMN, 1),
      });
      const lonely = gossiper(sim, 1, 0, EMPTY);
      gossiper(sim, 3, 0, FULL);
      plannerSystem(sim.world, ctxOf(sim));
      return { sim, lonely };
    };

    // The only ford lies forty rows down: further than an empty bar walks.
    const far = pairAcross(40);
    expect(far.sim.world.has(far.lonely, Chat)).toBe(false);
    // With the ford one row down the same pair chats.
    const near = pairAcross(2);
    expect(near.sim.world.has(near.lonely, Chat)).toBe(true);
  });

  it.each([
    ['just grown lonely, it leaves a far idler be', LONELY, false],
    ['on an empty bar it crosses the distance', EMPTY, true],
  ])('a seeker walks further the lonelier it is: %s', (_case, enjoyment, chats) => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    const lonely = gossiper(sim, 1, 0, enjoyment);
    gossiper(sim, 8, 0, FULL);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(lonely, Chat)).toBe(chats);
  });

  it('a partner is as far away as the steps to it, however its distance counts the rows', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 4) });
    const at = (e: Entity, hx: number, hy: number): Entity => {
      const p = sim.world.mut(e, Position);
      ({ x: p.x, y: p.y } = positionOfNode(hx, hy));
      return e;
    };
    const SEEKER_NODE = { hx: 6, hy: 2 };
    /** Two rows down: two steps away and three nodes of Manhattan distance. */
    const DIAGONAL_NODE = { hx: 7, hy: 4 };
    /** Two nodes along the row: two steps and two nodes away. */
    const ROW_NODE = { hx: 8, hy: 2 };
    for (const node of [DIAGONAL_NODE, ROW_NODE])
      expect(hexDistanceBetween(SEEKER_NODE.hx, SEEKER_NODE.hy, node.hx, node.hy)).toBe(2);
    const lonely = at(gossiper(sim, 0, 0, EMPTY), SEEKER_NODE.hx, SEEKER_NODE.hy);
    const diagonal = at(gossiper(sim, 0, 0, FULL), DIAGONAL_NODE.hx, DIAGONAL_NODE.hy);
    at(gossiper(sim, 0, 0, FULL), ROW_NODE.hx, ROW_NODE.hy);

    plannerSystem(sim.world, ctxOf(sim));

    // Equally far by the walk, so the lower id is taken.
    expect(sim.world.get(lonely, Chat)).toMatchObject({ partner: diagonal, seeker: true });
  });

  it('a partner within reach by steps is taken though its distance over the rows is longer', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 6) });
    const SEEKER_NODE = { hx: 4, hy: 2 };
    /** Eight rows down: the eight steps a settler just grown lonely walks, and twelve nodes of distance. */
    const PARTNER_NODE = { hx: 8, hy: 10 };
    const FIRST_REACH_STEPS = 8;
    expect(hexDistanceBetween(SEEKER_NODE.hx, SEEKER_NODE.hy, PARTNER_NODE.hx, PARTNER_NODE.hy)).toBe(
      FIRST_REACH_STEPS,
    );
    const lonely = gossiper(sim, 0, 0, LONELY);
    const idler = gossiper(sim, 0, 0, FULL);
    for (const [e, node] of [
      [lonely, SEEKER_NODE],
      [idler, PARTNER_NODE],
    ] as const) {
      const p = sim.world.mut(e, Position);
      ({ x: p.x, y: p.y } = positionOfNode(node.hx, node.hy));
    }

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(lonely, Chat)).toMatchObject({ partner: idler, seeker: true });
  });

  it('a player talk order spends the whole budget: a far, busy settler with a full bar is taken', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    const ordered = gossiper(sim, 1, 0, FULL);
    const busy = freshIdler(sim, 8, 0, FULL);
    sim.world.add(ordered, NeedOrder, { need: 'enjoyment' });

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(ordered, Chat)).toMatchObject({ partner: busy, seeker: true });
  });

  it('two busy neighbours short of company take one round in passing, then part', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = freshIdler(sim, 2, 0, WANTING); // no idle streak: between two tasks
    const b = freshIdler(sim, 3, 0, WANTING);

    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Chat)).toMatchObject({ partner: b, seeker: true, kind: 'passing' });

    let partnerTalked = false;
    for (let i = 0; i < 100 && sim.world.has(a, Chat); i++) {
      sim.step();
      partnerTalked ||= sim.world.tryGet(b, CurrentAtomic)?.atomicId === TALK;
    }
    expect(sim.world.has(a, Chat)).toBe(false);
    expect(partnerTalked).toBe(false);
    expect(needsOf(sim, a).enjoyment).toBeLessThan(WANTING);
    expect(needsOf(sim, b).enjoyment).toBeLessThan(WANTING);
  });

  it('a settler that has just fallen idle stands through the idle rounds before it chats', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = freshIdler(sim, 1, 0, fx.fromInt(0));
    const b = freshIdler(sim, 1, 0, fx.fromInt(0));
    sim.world.mut(b, Position).x = fx.add(fx.fromInt(1), fx.div(ONE, fx.fromInt(2)));
    const warmup = idleChatWarmupTicks(sim.content, settlerIdentity(sim.world, sim.content, a));

    let chatAt: number | undefined;
    for (let i = 0; i < warmup + 2 * IDLE_REPLAN_PERIOD_TICKS && chatAt === undefined; i++) {
      sim.step();
      if (sim.world.has(a, Chat)) chatAt = sim.tick;
    }
    expect(chatAt).toBeGreaterThanOrEqual(warmup);
    expect(chatAt).toBeLessThanOrEqual(warmup + IDLE_REPLAN_PERIOD_TICKS + 1);
  });

  it('a distant idle pair pairs up only after the paced wander roll - never on the first pass', () => {
    // Seed 5: the seeded stream's first 1/240 hit lands ~80 ticks in (an early-stream mulberry32
    // artifact makes some tiny seeds fire on the very first draw - that would defeat the "stands
    // around first" half of this test).
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(8, 1) });
    setNeedsEnabled(sim.world, false); // bars frozen at 0: the seek rung can't fire - only the wander can
    const a = gossiper(sim, 1, 0, fx.fromInt(0));
    const b = gossiper(sim, 3, 0, fx.fromInt(0));

    plannerSystem(sim.world, ctxOf(sim));

    // Nobody adjacent: no instant pairing and no instant walk - the wander waits out its 1/N-per-tick
    // roll, so idlers stand around instead of herding together the moment they spawn.
    expect(sim.world.has(a, Chat)).toBe(false);
    expect(sim.world.has(b, Chat)).toBe(false);
    expect(sim.world.has(a, MoveGoal)).toBe(false);

    // Deterministically (seeded roll) one of them eventually wanders over and the pair talks from
    // neighbouring lattice nodes - the bound covers many multiples of the mean wait.
    let talked = false;
    for (let i = 0; i < 3000 && !talked; i++) {
      sim.step();
      talked =
        sim.world.tryGet(a, CurrentAtomic)?.atomicId === TALK ||
        sim.world.tryGet(b, CurrentAtomic)?.atomicId === TALK;
    }
    expect(talked).toBe(true);
    const pa = sim.world.get(a, Position);
    const pb = sim.world.get(b, Position);
    expect(nodesAdjacent(nodeOfPosition(pa.x, pa.y), nodeOfPosition(pb.x, pb.y))).toBe(true);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('idle settlers chat even on a full company bar (no deficit required)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 1, 0, fx.fromInt(0));
    const b = gossiperBeside(sim, 1, 0, fx.fromInt(0));

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(a, Chat)).toMatchObject({ partner: b, seeker: true });
    expect(sim.world.get(b, Chat)).toMatchObject({ partner: a, seeker: false });
  });

  it('a finished chat leaves a cooldown: the pair rests, then chats again', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 1, 0, MILD);
    gossiperBeside(sim, 1, 0, MILD); // the neighbour `a` chats with - asserted through `a`'s side only

    let ended = false;
    for (let i = 0; i < 200 && !ended; i++) {
      sim.step();
      ended = sim.world.has(a, ChatCooldown) && !sim.world.has(a, Chat);
    }
    expect(ended).toBe(true); // the first chat ran its rounds and ended with the breather stamped
    sim.step();
    expect(sim.world.has(a, Chat)).toBe(false); // no instant re-grab - the planner pass stays free

    let rechatted = false;
    for (let i = 0; i < 2 * CHAT_COOLDOWN_TICKS && !rechatted; i++) {
      sim.step();
      rechatted = sim.world.has(a, Chat);
    }
    expect(rechatted).toBe(true); // the breather expired and the idle neighbours got back to gossip
  });

  it('soldiers never gossip - neither seeking nor as a partner (forbidatomic 13/14/15)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const soldier = owned(sim, needsSettlerAt(sim, 1, 0, { enjoyment: LONELY }));
    setSettlerJob(sim.world, soldier, SOLDIER_JOB);
    const civilian = gossiper(sim, 3, 0, LONELY);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(soldier, Chat)).toBe(false);
    expect(sim.world.has(civilian, Chat)).toBe(false); // nobody in range but the soldier
  });
});

describe('gossip chat rounds (GossipSystem)', () => {
  it('an adjacent pair starts a talk/listen round facing each other, on the shared clock', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim)); // pairs them (adjacent nodes - already in range)

    gossipSystem(sim.world, ctxOf(sim));

    const talkAtomic = sim.world.get(a, CurrentAtomic);
    const listenAtomic = sim.world.get(b, CurrentAtomic);
    expect(talkAtomic.atomicId).toBe(TALK); // the seeker speaks the first round
    expect(listenAtomic.atomicId).toBe(LISTEN);
    expect(talkAtomic.duration).toBe(20); // fixture viking_talk length
    expect(listenAtomic.duration).toBe(20);
    expect(talkAtomic.targetEntity).toBe(b); // each half targets its partner (render faces them)
    expect(listenAtomic.targetEntity).toBe(a);
  });

  it('the clip pulses refill both bars mid-round and a satisfied seeker goes back to work', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, MILD);
    treeAt(sim, 6, 0); // the errand the seeker abandoned - reclaimed once the chat satisfies it
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Chat)).toMatchObject({ partner: b, seeker: true });

    const before = needsOf(sim, a).enjoyment;
    // Half the 20-tick round: some (not all) of the five +800 pulses have landed.
    for (let i = 0; i < 10; i++) sim.step();
    const midway = needsOf(sim, a).enjoyment;
    expect(midway).toBeLessThan(before);
    expect(midway).toBeGreaterThan(fx.fromInt(0));

    // The full round restores a full bar (5×800 = 4000 units): the satisfied seeker leaves the chat, and
    // with its company met the work rung wins again - it walks off to the tree instead of re-chatting.
    let backToWork = false;
    for (let i = 0; i < 60 && !backToWork; i++) {
      sim.step();
      backToWork = !sim.world.has(a, Chat) && sim.world.has(a, MoveGoal);
    }
    expect(backToWork).toBe(true);
    expect(needsOf(sim, a).enjoyment).toBeLessThan(fx.div(ONE, fx.fromInt(10)));
  });

  it('the seeker walks to a distant partner, then the pair talks', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    const seeker = gossiper(sim, 1, 0, LONELY);
    const partner = gossiper(sim, 4, 0, fx.fromInt(0));

    plannerSystem(sim.world, ctxOf(sim)); // pair up (out of talk range)
    expect(sim.world.get(seeker, Chat).partner).toBe(partner);

    let talked = false;
    for (let i = 0; i < 300 && !talked; i++) {
      sim.step();
      talked = sim.world.tryGet(seeker, CurrentAtomic)?.atomicId === TALK;
    }
    expect(talked).toBe(true);
    // No gap: the pair talks from neighbouring lattice nodes, not across a free node.
    const ps = sim.world.get(seeker, Position);
    const pp = sim.world.get(partner, Position);
    expect(nodesAdjacent(nodeOfPosition(ps.x, ps.y), nodeOfPosition(pp.x, pp.y))).toBe(true);
    expect(sim.checkInvariants()).toEqual([]);
  });

  // A steep route ends with a step onto the partner's node, the seeker already standing beside it while
  // its live step still ends there.
  it('a seeker approaching along a steep route talks beside its partner, not on its node', () => {
    const [dx, dy] = [3, -6];
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(16, 16) });
    const seeker = gossiper(sim, 0, 0, LONELY);
    const partner = gossiper(sim, 0, 0, fx.fromInt(0));
    const partnerNode = { hx: 16, hy: 15 };
    Object.assign(sim.world.mut(partner, Position), positionOfNode(partnerNode.hx, partnerNode.hy));
    Object.assign(sim.world.mut(seeker, Position), positionOfNode(partnerNode.hx + dx, partnerNode.hy + dy));
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(seeker, Chat).partner).toBe(partner);

    expect(talkingNodes(sim, seeker, partner)).toEqual({ beside: true, shared: false });
  });

  // The node box's two corners across a row that the row leans away from lie two steps off.
  it('a seeker on a corner of the box around its partner steps beside it before they talk', () => {
    const seekerNode = { hx: 17, hy: 15 };
    const partnerNode = { hx: 16, hy: 14 };
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(16, 16) });
    const seeker = gossiper(sim, 0, 0, LONELY);
    const partner = gossiper(sim, 0, 0, fx.fromInt(0));
    Object.assign(sim.world.mut(partner, Position), positionOfNode(partnerNode.hx, partnerNode.hy));
    Object.assign(sim.world.mut(seeker, Position), positionOfNode(seekerNode.hx, seekerNode.hy));
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(seeker, Chat).partner).toBe(partner);

    expect(talkingNodes(sim, seeker, partner)).toEqual({ beside: true, shared: false });
  });

  it('a pair standing on one node steps apart before it talks', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 3) });
    const seeker = gossiper(sim, 1, 1, LONELY);
    const partner = gossiper(sim, 4, 1, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(seeker, Chat).partner).toBe(partner);
    // As a grabbed partner finishing its step onto the seeker's node leaves them.
    Object.assign(sim.world.mut(seeker, Position), sim.world.get(partner, Position));

    expect(talkingNodes(sim, seeker, partner)).toEqual({ beside: true, shared: false });
  });

  it('a pressing survival need cancels the chat (company never outranks hunger)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim));
    gossipSystem(sim.world, ctxOf(sim)); // the round starts

    setNeeds(sim, b, { hunger: justAbove(NEED_DRIVE_THRESHOLD) });
    gossipSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, Chat)).toBe(false);
    expect(sim.world.has(b, Chat)).toBe(false);
    // The interruptible talk/listen clips were cut short so the eat drive can fire at once.
    expect(sim.world.has(a, CurrentAtomic)).toBe(false);
    expect(sim.world.has(b, CurrentAtomic)).toBe(false);
  });

  it('a player order on one half ends the chat - the other never talks into the air', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim));
    gossipSystem(sim.world, ctxOf(sim)); // the round starts

    // A move order steals `b` mid-round (moveUnit clears its atomic and stamps PlayerOrder).
    removeCurrentAtomic(sim.world, b);
    sim.world.add(b, PlayerOrder, {});
    gossipSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, Chat)).toBe(false);
    expect(sim.world.has(b, Chat)).toBe(false);
    expect(sim.world.has(a, CurrentAtomic)).toBe(false); // the talker was cut too, not left mid-clip
  });

  it('idle chatter yields to work: a tree felled into range sends one half off and frees the other at once', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, MILD);
    const b = gossiperBeside(sim, 2, 0, MILD);
    plannerSystem(sim.world, ctxOf(sim)); // nothing to do: the idle rung pairs them
    gossipSystem(sim.world, ctxOf(sim)); // the round starts
    expect(sim.world.get(a, Chat).kind).toBe('pastime');
    expect(sim.world.get(a, CurrentAtomic).atomicId).toBe(TALK);

    treeAt(sim, 6, 0);
    plannerSystem(sim.world, { ...ctxOf(sim), tick: idleReplanTick(sim.world, a, sim.tick) });

    // The first half planned walks off to the tree in this very pass, dropping its clip mid-round, and
    // the other half is freed with the chat rather than left listening into the air.
    expect(sim.world.has(a, Chat)).toBe(false);
    expect(sim.world.has(b, Chat)).toBe(false);
    expect(sim.world.has(a, MoveGoal)).toBe(true);
    expect(sim.world.tryGet(a, CurrentAtomic)?.atomicId).not.toBe(TALK);
    expect(sim.world.tryGet(b, CurrentAtomic)?.atomicId).not.toBe(LISTEN);
    expect(sim.world.has(b, ChatCooldown)).toBe(true);
  });

  it('a company-need chat holds both halves against work until the seeker is satisfied', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim)); // the seek rung pairs them
    gossipSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Chat).kind).toBe('company');

    treeAt(sim, 6, 0);
    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(a, Chat)).toMatchObject({ partner: b });
    expect(sim.world.get(b, Chat)).toMatchObject({ partner: a });
    expect(sim.world.get(a, CurrentAtomic).atomicId).toBe(TALK);
    expect(sim.world.get(b, CurrentAtomic).atomicId).toBe(LISTEN);
  });

  it('a company-need chat parts once a script freezes the seeker, whose bar can no longer be met', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim));
    gossipSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Chat).kind).toBe('company');

    setMissionBehaviour(sim.world, a, MISSION_BEHAVIOUR.NEEDS_FROZEN, true);
    treeAt(sim, 6, 0); // work for both once the chat lets them go
    for (let i = 0; i < 200; i++) sim.step();

    expect(sim.world.tryGet(a, Chat)?.kind).not.toBe('company');
    expect(sim.world.tryGet(b, Chat)?.kind).not.toBe('company');
  });

  it('a talk order on an idle chatter keeps the chat it stands in and holds it against work', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, MILD);
    const b = gossiperBeside(sim, 2, 0, MILD);
    plannerSystem(sim.world, ctxOf(sim));
    gossipSystem(sim.world, ctxOf(sim));

    sim.world.add(a, NeedOrder, { need: 'enjoyment' });
    treeAt(sim, 6, 0);
    plannerSystem(sim.world, { ...ctxOf(sim), tick: idleReplanTick(sim.world, a, sim.tick) });

    expect(sim.world.get(a, Chat)).toMatchObject({ partner: b, kind: 'company' });
    expect(sim.world.get(b, Chat)).toMatchObject({ partner: a, kind: 'company' });
    expect(sim.world.get(a, CurrentAtomic).atomicId).toBe(TALK);
    expect(sim.world.has(a, MoveGoal)).toBe(false);
  });

  it('a dead partner ends the chat cleanly', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const a = gossiper(sim, 2, 0, LONELY);
    const b = gossiperBeside(sim, 2, 0, fx.fromInt(0));
    plannerSystem(sim.world, ctxOf(sim));

    sim.world.destroy(b);
    gossipSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, Chat)).toBe(false);
  });
});
