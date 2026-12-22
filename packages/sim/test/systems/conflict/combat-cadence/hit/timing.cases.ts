import { parseContentSet, WERESNAKE_TRIBE } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  CurrentAtomic,
  Health,
  Owner,
  Position,
  ResourceFootprint,
  Stance,
  WALK_DIRECTION,
  WalkFacing,
} from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  nodeOfPosition,
  playerCommand,
  positionOfNode,
  restoreSimulation,
  Simulation,
} from '../../../../../src/index.js';
import {
  attackClipTiming,
  attackerWeapon,
  startAttack,
} from '../../../../../src/systems/conflict/weapons.js';
import {
  atomicSystem,
  BLOW_TAKEN_POINTS_RATE,
  combatSystem,
  fightUnitsPerClipTick,
  MELEE_BLOW_POINTS_RATE,
  REGENERATION_HITPOINTS_PER_TICK,
  slowedFightUnits,
  WEAPON_MAIN_TYPE,
  withFightExperience,
  withTakenBonuses,
} from '../../../../../src/systems/index.js';
import {
  ATOMIC_EVENT_TYPE_ATTACK,
  ATOMIC_EVENT_TYPE_MOVE_FORWARD,
  ATOMIC_EVENT_TYPE_PLAY_SOUND_FX,
} from '../../../../../src/systems/readviews/animations.js';
import { MILITARY_MODE, settlerIdentity } from '../../../../../src/systems/readviews/index.js';
import { lungeForward } from '../../../../../src/systems/settlers/atomics/effects/combat/index.js';
import { withLooks } from '../../../../fixtures/content/looks.js';
import { fixtureTick, nextTickCtxOf } from '../../../../fixtures/context.js';
import {
  ADULT_ANIMAL_JOB,
  ATTACK_ATOMIC,
  combatCadenceContent,
  ctxOf,
  FIST_WEAPON_TYPE,
  fighterAt,
  fighterAtNode,
  grass,
  IRON_SPEAR_DAMAGE,
  OTHER,
  QUIET_FORM_JOB,
  SAXON,
  SOLDIER_BOW,
  SOLDIER_SPEAR,
  SOLDIER_SWORD_LONG,
  SOLDIER_UNARMED,
  startSwing,
  VIKING,
  WOLF_TRIBE,
  WOMAN,
} from '../support.js';

/** The sound-bank group the synthetic clips cue. */
const CUED_SOUND = 77;

describe('combatSystem - the swing carries the ATTACK-event hit-frame + the weapon class', () => {
  it('binds a jobless wild animal to its adult clip and carries the lunge heading instead of a facing', () => {
    const base = combatCadenceContent();
    const idleJob = base.jobs[0];
    const weapon = base.weapons[0];
    if (idleJob === undefined || weapon === undefined) throw new Error('missing test content');
    const content = parseContentSet(
      withLooks({
        ...base,
        jobs: [...base.jobs, { ...idleJob, typeId: ADULT_ANIMAL_JOB, id: 'adult_animal' }],
        tribes: base.tribes.map((tribe) =>
          tribe.typeId === WOLF_TRIBE
            ? {
                ...tribe,
                atomicBindings: [
                  ...tribe.atomicBindings,
                  { jobType: ADULT_ANIMAL_JOB, atomicId: ATTACK_ATOMIC, animation: 'animal_test_attack' },
                ],
              }
            : tribe,
        ),
        atomicAnimations: [
          ...base.atomicAnimations,
          {
            id: 'animal_test_attack',
            name: 'animal_test_attack',
            length: 24,
            events: [
              { at: 0, type: ATOMIC_EVENT_TYPE_PLAY_SOUND_FX, value: CUED_SOUND },
              { at: 6, type: ATOMIC_EVENT_TYPE_ATTACK },
              { at: 10, type: ATOMIC_EVENT_TYPE_ATTACK },
              { at: 22, type: ATOMIC_EVENT_TYPE_MOVE_FORWARD },
            ],
          },
        ],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grass(3, 1) });
    const wolf = fighterAtNode(sim, 0, 0, WOLF_TRIBE, null);
    const target = fighterAtNode(sim, 1, 0, OTHER, null);
    startAttack(
      sim.world,
      ctxOf(sim),
      settlerIdentity(sim.world, sim.content, wolf),
      wolf,
      target,
      { damage: 100, hitSoundType: undefined },
      weapon,
    );
    const swing = sim.world.get(wolf, CurrentAtomic);
    expect(swing.duration).toBe(24);
    expect(swing.effect).toEqual({
      kind: 'attack',
      target,
      damage: 100,
      hitFrames: [6, 10],
      lunge: { frames: [22], direction: WALK_DIRECTION.E },
      weaponMainType: WEAPON_MAIN_TYPE.UNARMED,
      maxRange: 1,
    });
    // No walk facing is left behind for a later walk to show stale.
    expect(sim.world.has(wolf, WalkFacing)).toBe(false);
    atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.events.current()).toContainEqual({ kind: 'atomicSound', entity: wolf, soundType: CUED_SOUND });
  });

  it('keeps a natural weapon across form jobs; a person form never lunges, even on an animal clip', () => {
    const base = combatCadenceContent();
    const idleJob = base.jobs[0];
    const soldierWeapon = base.weapons[1];
    if (idleJob === undefined || soldierWeapon === undefined) throw new Error('missing test content');
    const content = parseContentSet(
      withLooks({
        ...base,
        jobs: [...base.jobs, { ...idleJob, typeId: QUIET_FORM_JOB, id: 'animal_form' }],
        tribes: base.tribes.map((tribe) =>
          tribe.typeId === VIKING
            ? {
                ...tribe,
                typeId: WERESNAKE_TRIBE,
                id: 'weresnake',
                naturalWeaponType: FIST_WEAPON_TYPE,
                jobEnables: [],
                atomicBindings: [
                  ...tribe.atomicBindings,
                  { jobType: SOLDIER_SPEAR, atomicId: ATTACK_ATOMIC, animation: 'animal_form_attack' },
                  { jobType: QUIET_FORM_JOB, atomicId: ATTACK_ATOMIC, animation: 'quiet_form_attack' },
                ],
              }
            : tribe,
        ),
        weapons: [
          {
            ...soldierWeapon,
            id: 'earlier_form_weapon',
            tribeType: WERESNAKE_TRIBE,
            jobType: QUIET_FORM_JOB,
            damage: { '0': 100 },
          },
          ...base.weapons.map((weapon) =>
            weapon.tribeType === VIKING ? { ...weapon, tribeType: WERESNAKE_TRIBE } : weapon,
          ),
        ],
        atomicAnimations: [
          ...base.atomicAnimations,
          {
            id: 'animal_form_attack',
            name: 'animal_form_attack',
            length: 24,
            events: [
              { at: 6, type: ATOMIC_EVENT_TYPE_ATTACK },
              { at: 22, type: ATOMIC_EVENT_TYPE_MOVE_FORWARD },
            ],
          },
          {
            id: 'quiet_form_attack',
            name: 'quiet_form_attack',
            length: 4,
            events: [{ at: 1, type: ATOMIC_EVENT_TYPE_PLAY_SOUND_FX, value: CUED_SOUND }],
          },
        ],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grass(3, 1) });
    const form = fighterAtNode(sim, 0, 0, WERESNAKE_TRIBE, SOLDIER_SPEAR);
    const target = fighterAtNode(sim, 1, 0, OTHER, null);
    const armed = attackerWeapon(ctxOf(sim), WERESNAKE_TRIBE, SOLDIER_SPEAR);
    expect(armed?.weapon.id).toBe('fist');
    if (armed === null) throw new Error('missing retained weapon');
    startAttack(
      sim.world,
      ctxOf(sim),
      settlerIdentity(sim.world, sim.content, form),
      form,
      target,
      { damage: 100, hitSoundType: undefined },
      armed.weapon,
    );
    expect(sim.world.get(form, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target,
      damage: 100,
      hitFrames: [6],
      weaponMainType: WEAPON_MAIN_TYPE.UNARMED,
      maxRange: 1,
    });

    const quiet = fighterAtNode(sim, 3, 0, WERESNAKE_TRIBE, QUIET_FORM_JOB);
    const quietTarget = fighterAtNode(sim, 4, 0, OTHER, null, { hitpoints: 1000 });
    const quietArmed = attackerWeapon(ctxOf(sim), WERESNAKE_TRIBE, QUIET_FORM_JOB);
    expect(quietArmed?.weapon.id).toBe('fist');
    if (quietArmed === null) throw new Error('missing retained weapon');
    startAttack(
      sim.world,
      ctxOf(sim),
      settlerIdentity(sim.world, sim.content, quiet),
      quiet,
      quietTarget,
      { damage: 100, hitSoundType: undefined },
      quietArmed.weapon,
    );
    expect(sim.world.get(quiet, CurrentAtomic).effect).toMatchObject({ hitFrames: [] });
    for (let i = 0; i < 4; i++) atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(quietTarget, Health).hitpoints).toBe(1000);
    // Past the animal clip's forward event: the person form has not moved.
    for (let i = 4; i < 22; i++) atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(form, Position)).toEqual(positionOfNode(0, 0));
  });

  it('lands every authored hit event of a multi-blow clip, and a swing restored between blows lands the rest', () => {
    const blows = [6, 10, 22];
    const clipLength = 32;
    const [firstBlow] = blows;
    if (firstBlow === undefined) throw new Error('missing blow');
    const base = combatCadenceContent();
    const content = parseContentSet({
      ...base,
      atomicAnimations: base.atomicAnimations.map((clip) =>
        clip.name === 'soldier_attack_unarmed'
          ? {
              ...clip,
              length: clipLength,
              events: blows.map((at) => ({ at, type: ATOMIC_EVENT_TYPE_ATTACK })),
            }
          : clip,
      ),
    });
    const sim = new Simulation({ seed: 1, content, map: grass(3, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, SOLDIER_UNARMED);
    const target = fighterAtNode(sim, 1, 0, OTHER, null, { hitpoints: 10_000 });
    combatSystem(sim.world, ctxOf(sim));
    const swing = sim.world.get(attacker, CurrentAtomic);
    expect(swing.duration).toBe(clipLength);
    expect(swing.effect).toMatchObject({ hitFrames: blows });

    // The clip frames whose blows land over ticks `from..to` of the swing: frame `f` fires on tick `f + 1`.
    const hitFrames = (run: Simulation, from: number, to: number): number[] => {
      const landed: number[] = [];
      let priorHp = run.world.get(target, Health).hitpoints;
      for (let tick = from; tick <= to; tick++) {
        atomicSystem(run.world, nextTickCtxOf(run));
        const hp = run.world.get(target, Health).hitpoints;
        if (hp < priorHp) landed.push(tick - 1);
        priorHp = hp;
      }
      return landed;
    };
    expect(hitFrames(sim, 1, firstBlow + 1)).toEqual([firstBlow]);
    const saved = exportSaveGame(sim);
    const restored = restoreSimulation(
      { ...saved, header: { ...saved.header, tick: fixtureTick(sim) } },
      { content, map: grass(3, 1) },
    );
    expect(hitFrames(restored, firstBlow + 2, clipLength)).toEqual(blows.slice(1));
    expect(restored.world.has(attacker, CurrentAtomic)).toBe(false);
  });
});

describe('atomicSystem - repeating swings at the animation cadence', () => {
  it('a survivor is re-struck one animation-length apart (cadence IS the swing length)', () => {
    const sim = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(3, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, SOLDIER_SPEAR); // spear: 27-frame swing, ATTACK @17
    const target = fighterAt(sim, 1, 0, OTHER, null, { hitpoints: 1_000_000 });

    const hitTicks: number[] = [];
    // Damage is summed blow by blow rather than read off the end state: a fed settler heals between
    // blows, so the pool climbs back between them.
    let dealt = 0;
    let prevHp = sim.world.get(target, Health).hitpoints;
    for (let tick = 1; tick <= 60; tick++) {
      sim.step();
      const hp = sim.world.get(target, Health).hitpoints;
      if (hp < prevHp) {
        hitTicks.push(tick);
        dealt += prevHp - hp;
      }
      prevHp = hp;
    }

    expect(hitTicks.length).toBeGreaterThanOrEqual(2);
    // Consecutive blows land exactly one swing (27 ticks) apart - the cadence is the animation length,
    // no invented cooldown.
    const firstHit = hitTicks[0];
    const secondHit = hitTicks[1];
    if (firstHit === undefined || secondHit === undefined) throw new Error('expected two hits');
    expect(secondHit - firstHit).toBe(27);
    // Each blow took the spear-vs-unarmored column off the pool, raised by the blow time the striker landed
    // before it and cut by the blow time the target took, each gain slowed by what its counter held. The
    // needs pass runs ahead of the blow, so every blow after the first lands on a tick that also heals.
    const column = IRON_SPEAR_DAMAGE['0'];
    const clip = attackClipTiming(sim.content, settlerIdentity(sim.world, sim.content, attacker)).length;
    const struck = clip * fightUnitsPerClipTick(MELEE_BLOW_POINTS_RATE);
    const taken = clip * fightUnitsPerClipTick(BLOW_TAKEN_POINTS_RATE);
    let struckHeld = 0;
    let takenHeld = 0;
    let blows = 0;
    for (let k = 0; k < hitTicks.length; k++) {
      blows += withTakenBonuses(withFightExperience(column, struckHeld), takenHeld);
      struckHeld += slowedFightUnits(struck, struckHeld);
      takenHeld += slowedFightUnits(taken, takenHeld);
    }
    const expected = blows - (hitTicks.length - 1) * REGENERATION_HITPOINTS_PER_TICK;
    expect(dealt).toBe(expected);
  });
});

describe("atomicSystem - an animal attack clip's forward event", () => {
  /** A synthetic unwalkable ground type. */
  const WATER = 1;
  const LUNGE_FRAME = 3;
  const SWING_LENGTH = 4;
  const nodeOf = (sim: Simulation, e: Entity): readonly [number, number] => {
    const p = sim.world.get(e, Position);
    const { hx, hy } = nodeOfPosition(p.x, p.y);
    return [hx, hy];
  };

  it('steps at its lunge frame along the heading the swing carries, also after a restore', () => {
    const content = combatCadenceContent();
    const sim = new Simulation({ seed: 1, content, map: grass(3, 1) });
    const wolf = fighterAtNode(sim, 1, 0, WOLF_TRIBE, null);
    const target = fighterAtNode(sim, 3, 0, OTHER, null);
    const lunge = { frames: [LUNGE_FRAME], direction: WALK_DIRECTION.E };
    startSwing(sim, wolf, { target, damage: 0, hitFrames: [], lunge }, SWING_LENGTH);
    // Frame `LUNGE_FRAME` fires on tick `LUNGE_FRAME + 1`, after the restore below.
    for (let tick = 1; tick <= LUNGE_FRAME; tick++) atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(nodeOf(sim, wolf)).toEqual([1, 0]);

    const saved = exportSaveGame(sim);
    const restored = restoreSimulation(
      { ...saved, header: { ...saved.header, tick: fixtureTick(sim) } },
      { content, map: grass(3, 1) },
    );
    atomicSystem(restored.world, nextTickCtxOf(restored));
    expect(nodeOf(restored, wolf)).toEqual([2, 0]);
  });

  it('stays put before unwalkable ground or a dynamic block, but not before a unit', () => {
    const base = combatCadenceContent();
    const content = parseContentSet({
      ...base,
      landscape: [...base.landscape, { typeId: WATER, id: 'water', walkable: false, buildable: false }],
    });
    const open = grass(4, 3);
    const water = {
      ...open,
      typeIds: open.typeIds.map((type, n) => (n === 2 * open.width + 4 ? WATER : type)),
    };
    const sim = new Simulation({ seed: 1, content, map: water });
    const wolf = fighterAtNode(sim, 3, 2, WOLF_TRIBE, null);
    const tree = sim.world.create();
    sim.world.add(tree, Position, positionOfNode(2, 2));
    sim.world.add(tree, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    fighterAtNode(sim, 3, 1, OTHER, null);

    lungeForward(sim.world, ctxOf(sim), wolf, WALK_DIRECTION.E); // water at (4, 2)
    expect(nodeOf(sim, wolf)).toEqual([3, 2]);
    lungeForward(sim.world, ctxOf(sim), wolf, WALK_DIRECTION.W); // the tree's body at (2, 2)
    expect(nodeOf(sim, wolf)).toEqual([3, 2]);
    lungeForward(sim.world, ctxOf(sim), wolf, WALK_DIRECTION.NE); // a person stands at (3, 1)
    expect(nodeOf(sim, wolf)).toEqual([3, 1]);
  });
});

describe('the same attack order repeated', () => {
  const ROW = 4;
  const TICKS = 300;
  const TOUGH_HITPOINTS = 100_000_000;

  /** The hitpoints a target `distance` nodes off loses over the run when the attacker is ordered at it
   *  every `every` ticks, 0 for the one order; plus the node the attacker ends on. */
  function fight(job: number, distance: number, every: number): { lost: number; x: number } {
    const s = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(30, 6) });
    const attacker = fighterAtNode(s, 4, ROW, VIKING, job);
    s.world.add(attacker, Owner, { player: 1 });
    s.world.add(attacker, Stance, { mode: MILITARY_MODE.IGNORE, anchorCell: null });
    const target = fighterAtNode(s, 4 + distance, ROW, SAXON, WOMAN, { hitpoints: TOUGH_HITPOINTS });
    s.world.add(target, Owner, { player: 2 });
    s.world.add(target, Stance, { mode: MILITARY_MODE.IGNORE, anchorCell: null });
    for (let tick = 0; tick < TICKS; tick++) {
      if (tick === 0 || (every > 0 && tick % every === 0)) {
        s.enqueue(playerCommand(1, { kind: 'attackUnit', entity: attacker, target }));
      }
      s.step();
    }
    return {
      lost: TOUGH_HITPOINTS - s.world.get(target, Health).hitpoints,
      x: s.world.get(attacker, Position).x,
    };
  }

  it('lands every blow a single order would, in melee and at range', () => {
    for (const [job, distance] of [
      [SOLDIER_SWORD_LONG, 2],
      [SOLDIER_BOW, 8],
    ] as const) {
      const once = fight(job, distance, 0);
      expect(once.lost).toBeGreaterThan(0);
      expect(fight(job, distance, 1)).toEqual(once);
    }
  });

  it('leaves the swing of a target the fighter engaged on its own alone', () => {
    const s = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(30, 6) });
    const soldier = fighterAtNode(s, 4, ROW, VIKING, SOLDIER_SWORD_LONG);
    s.world.add(soldier, Owner, { player: 1 });
    s.world.add(soldier, Stance, { mode: MILITARY_MODE.ATTACK, anchorCell: null });
    const target = fighterAtNode(s, 6, ROW, SAXON, WOMAN, { hitpoints: TOUGH_HITPOINTS });
    s.world.add(target, Owner, { player: 2 });
    s.world.add(target, Stance, { mode: MILITARY_MODE.IGNORE, anchorCell: null });
    const swinging = (): boolean => s.world.tryGet(soldier, CurrentAtomic)?.effect.kind === 'attack';
    for (let tick = 0; tick < TICKS && !swinging(); tick++) s.step();
    const swing = s.world.get(soldier, CurrentAtomic);
    s.enqueue(playerCommand(1, { kind: 'attackUnit', entity: soldier, target }));
    s.step();
    expect(s.world.get(soldier, CurrentAtomic)).toBe(swing);
  });

  it('keeps walking the chase', () => {
    const FAR = 30;
    expect(fight(SOLDIER_SWORD_LONG, FAR, 1)).toEqual(fight(SOLDIER_SWORD_LONG, FAR, 0));
  });
});
