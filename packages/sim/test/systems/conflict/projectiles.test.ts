import { type ContentSet, IR_VERSION, MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Armor,
  AttackOrder,
  addWildlife,
  Building,
  CurrentAtomic,
  Felling,
  GroundDrop,
  Health,
  MoveGoal,
  Owner,
  Position,
  Projectile,
  Regrowth,
  Resource,
  Resting,
  SettlerProgress,
  Stance,
  Stockpile,
  Stump,
  setCustomRules,
  setMissionBehaviour,
  setPeaceTime,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  type Fixed,
  fx,
  nodeOfPosition,
  ONE,
  positionOfNode,
  Simulation,
  TICKS_PER_SECOND,
} from '../../../src/index.js';
import { hexNeighboursOf } from '../../../src/nav/halfcell.js';
import { combatSystem } from '../../../src/systems/conflict/combat.js';
import { projectileSystem } from '../../../src/systems/conflict/projectile.js';
import { SHELTER_SHOT_PERIOD_TICKS } from '../../../src/systems/conflict/shelter-fire.js';
import {
  anchorOnlyFootprint,
  FIGHT_EXPERIENCE_TYPE,
  FIGHT_EXPERIENCE_UNITS_PER_POINT,
  fightUnitsOfPoints,
  slowedFightUnits,
  stampResourceFootprintData,
} from '../../../src/systems/index.js';
import {
  ARMOR_MATERIAL,
  MILITARY_MODE,
  WILDLIFE_DAMAGE_COLUMN,
} from '../../../src/systems/readviews/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { ctxOf } from '../../fixtures/context.js';
import { addSettlerOfTribe, makeHeroOf } from '../../fixtures/settler.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

/**
 * Ranged-combat (projectile) tests - the flight half of combat: a bow shot LAUNCHES a projectile entity
 * at the shooter's ATTACK-event (release) frame, the projectile freezes its aim and, where it comes down,
 * strikes whatever enemy stands there (not instantly), and an enemy inside the weapon's dead zone
 * (< minRange) is never shot. The archer is a practised bowman, so its shots land true; the scatter of a
 * novice is covered in `shot-aim.test.ts`.
 *
 * The combatants are UNOWNED and of DIFFERENT tribes (a viking archer vs an unrecorded "frank" - a valid
 * civ enemy, see `mayAttack`), so the fight runs on the legacy tribe-hostility axis with no Stance/advance
 * machinery: the archer stands and shoots, the (unarmed) target stands still. The bow's ATTACK event fires
 * at frame 6 of its length-12 draw, so a swing that STARTED at tick T looses its arrow 7 ticks later.
 */

const VIKING = 1; // a civilization tribe (carries a jobEnables tech edge)
const FRANK = 2; // a different tribe with no animal record - a valid civ enemy, the target
/** The soldier's profession, which the bow class descends from. */
const SOLDIER = 31;
const ARCHER = 40; // the short-bow soldier job (real jobtypes id) - binds the bow by (tribe, job)
const HERO = 70; // a hero trade, by its `hero` id prefix, carrying the same bow
const HERO_PROFESSION = 69; // the profession a hero holds, which his hero plays as `HERO`
/** The hero `HERO` plays, by its heroes-lane number. */
const ARCHER_HERO = 2;
/** The hero the profession's own job plays. */
const UNARMED_HERO = 1;
const HERO_BOW = 21;
const HUT = 2; // a one-node building that covers the node it stands on
const IDLE = 0;
/** A cell at the far end of the 28-cell test row, out of every fight. */
const FAR_COMRADE_X = 26;
const BOW = 20; // the bow weapon typeId
const COIN = 3; // the good the viking tech edge unlocks (makes VIKING read as a civ, not an animal)
const ARROW = 1; // munitiontype 1 (bow ammo)
const BOW_SPEED = 8; // the real short/long-bow `speed`
const BOW_MIN = 3; // minimumrange - a bow's close-in dead zone
const BOW_MAX = 20; // maximumrange
const BOW_LEN = 12; // the draw animation's length
const RELEASE_FRAME = 6; // the ATTACK event frame (the arrow is loosed here, mid-draw)
const BOW_DAMAGE = 30; // damage vs an unarmored (class-0) target
const BOW_HIT_SOUND = 77; // `soundtype_Hit 0`: the arrow's impact group id on a bare target
const TARGET_HP = 1000; // high enough that one 30-dmg hit leaves the target alive (Health stays present)
const CHAIN = 3; // an armor class whose column the bow lists apart from a bare target's
const BOW_DAMAGE_VS_CHAIN = 12;
const BOW_HIT_SOUND_VS_CHAIN = 88; // the arrow's impact group id on a chain-armored target
const BOW_DAMAGE_VS_HOUSE = 5;
/** The bow's animal column; it lists no leather column, so a wild animal takes only this. */
const BOW_DAMAGE_VS_WILDLIFE = 21;
/** A tribe the content gives no record: a beast of it is wildlife by its components alone. */
const WOLF = 9;
/** An armor class on the chain column whose `blockingValue` takes a whole arrow. */
const PROOF_CHAIN = 4;
/** The bow's weapon class, which keys the fight bucket a shot trains. */
const BOW_MAIN_TYPE = 6;

/** A same-row shot at the cell 8 tiles east: 16 map points, so a `speed 8` bow flies 16 ticks and, the
 *  release tick counting toward them, strikes 15 ticks after it. */
const SHOT_TILES = 8;
const SHOT_LAND_TICKS = 15;
/** The chord's first step: the shot reaches its aim the tick before it lands, so the chord is split in
 *  one tick fewer than the wait for the strike. */
const FIRST_STEP: Fixed = fx.mulDiv(fx.fromInt(SHOT_TILES), fx.fromInt(1), fx.fromInt(SHOT_LAND_TICKS - 1));

function content(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-projectile-test' }, locale: 'eng' },
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: COIN, id: 'coin' },
      ],
      jobs: [
        { typeId: IDLE, id: 'idle' },
        { typeId: SOLDIER, id: 'soldier_unarmed' },
        { typeId: ARCHER, id: 'soldier_bow_short', baseJob: SOLDIER },
        {
          typeId: HERO_PROFESSION,
          id: 'hero_unarmed',
          plays: { profession: HERO_PROFESSION, hero: UNARMED_HERO },
        },
        { typeId: HERO, id: 'hero_archer', plays: { profession: HERO_PROFESSION, hero: ARCHER_HERO } },
      ],
      heroes: [
        { typeId: UNARMED_HERO, id: 'unarmed', playedJob: HERO_PROFESSION },
        { typeId: ARCHER_HERO, id: 'archer', playedJob: HERO },
      ],
      buildings: [
        { typeId: 1, id: 'headquarters', kind: 'storage' },
        {
          typeId: HUT,
          id: 'hut',
          kind: 'home',
          footprint: { blocked: [{ dx: 0, dy: 0 }], door: { dx: 0, dy: 2 } },
        },
      ],
      landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
      weapons: [
        {
          typeId: BOW,
          id: 'viking_bow',
          tribeType: VIKING,
          jobType: ARCHER,
          mainType: 6, // bow class
          munitionType: ARROW, // ranged marker - makes this a projectile weapon
          speed: BOW_SPEED,
          minRange: BOW_MIN,
          maxRange: BOW_MAX,
          damage: {
            '0': BOW_DAMAGE,
            [CHAIN]: BOW_DAMAGE_VS_CHAIN,
            [ARMOR_MATERIAL.HOUSE]: BOW_DAMAGE_VS_HOUSE,
            [WILDLIFE_DAMAGE_COLUMN]: BOW_DAMAGE_VS_WILDLIFE,
          },
          hitSounds: { '0': BOW_HIT_SOUND, [CHAIN]: BOW_HIT_SOUND_VS_CHAIN },
        },
        {
          typeId: HERO_BOW,
          id: 'viking_hero_bow',
          tribeType: VIKING,
          jobType: HERO,
          mainType: 6,
          munitionType: ARROW,
          speed: BOW_SPEED,
          minRange: BOW_MIN,
          maxRange: BOW_MAX,
          damage: { '0': BOW_DAMAGE },
        },
      ],
      armor: [
        { typeId: PROOF_CHAIN, id: 'proof_chain', materialType: CHAIN, blockingValue: BOW_DAMAGE_VS_CHAIN },
      ],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          // The archer's attack atomic (81) binds to a bow draw whose ATTACK event (type 25) sits at the
          // release frame - the projectile is loosed there, not at the draw's completion.
          atomicBindings: [
            { jobType: ARCHER, atomicId: 81, animation: 'viking_bow_attack' },
            { jobType: HERO, atomicId: 81, animation: 'viking_bow_attack' },
          ],
          jobEnables: [{ jobType: ARCHER, kind: 'good', targetId: COIN }],
        },
      ],
      atomicAnimations: [
        {
          id: 'viking_bow_attack',
          name: 'viking_bow_attack',
          length: BOW_LEN,
          events: [{ at: RELEASE_FRAME, type: 25 }],
        },
      ],
    }),
  );
}

/** A combatant: a settler with a Health pool at (x,y). `tribe`/`jobType` decide its weapon. */
function fighterAt(
  sim: Simulation,
  x: number,
  y: number,
  tribe: number,
  jobType: number,
  hitpoints = TARGET_HP,
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addSettlerOfTribe(sim, e, {
    tribe,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Health, { hitpoints, max: hitpoints });
  return e;
}

/** Ticks and shots enough to see a novice stray: most of its long shots do. */
const AIM_SAMPLE_TICKS = 300;
const AIM_MIN_SHOTS = 5;

/** Fight points past which a bowman never scatters: the aim roll tops out at 99, against points plus 10. */
const MARKSMAN_POINTS = 90;
/** The owner's blow-time rate of a landed shot, in points per second of the shooter's attack clip. */
const SHOT_POINTS_PER_SECOND = 0.5;
/** The owner's blow-time rate of a blow taken, in points per second of the attacker's cadence. */
const TAKEN_POINTS_PER_SECOND = 0.5;

/** An archer practised enough that every shot lands on its aim. */
function marksmanAt(sim: Simulation, x: number, y: number): Entity {
  const archer = fighterAt(sim, x, y, VIKING, ARCHER);
  sim.world
    .mut(archer, SettlerProgress)
    .experience.set(FIGHT_EXPERIENCE_TYPE.PERSONAL, fightUnitsOfPoints(MARKSMAN_POINTS));
  return archer;
}

/** The stored units a landed bow shot earns a marksman: its blow time, slowed by the points he holds. */
function marksmanShotGain(): number {
  const whole = fightUnitsOfPoints((BOW_LEN / TICKS_PER_SECOND) * SHOT_POINTS_PER_SECOND);
  return slowedFightUnits(whole, fightUnitsOfPoints(MARKSMAN_POINTS));
}

/** The projectiles currently in flight. */
function projectiles(sim: Simulation): Entity[] {
  return [...sim.world.query(Projectile)];
}

/** Step until a projectile is in flight (or `max` ticks pass, guarding a broken test from hanging). */
function stepToLaunch(sim: Simulation, max = 30): void {
  for (let i = 0; i < max && projectiles(sim).length === 0; i++) sim.step();
}

/** The single shot in flight, failing with the real reason when nothing was ever loosed. */
function shotInFlight(sim: Simulation): Entity {
  const shot = projectiles(sim)[0];
  if (shot === undefined) throw new Error('no projectile in flight');
  return shot;
}

describe('projectiles - launch at the release frame, no instant hit', () => {
  it('the bow is classified ranged and carries its extracted speed (the data seed)', () => {
    const w = content().weapons[0];
    expect(w?.munitionType).toBe(ARROW);
    expect(w?.speed).toBe(BOW_SPEED);
  });

  it('launches a projectile only AT the release frame - none before, and no instant damage', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    const archer = marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes away - inside the 3..20 band, so the archer fires

    // The swing is added on tick 1 (combatSystem) and plays frame 0 on tick 2; the ATTACK event is frame 6,
    // so the arrow looses on tick 8. Through tick 7 there is no projectile and no damage.
    for (let i = 0; i <= RELEASE_FRAME; i++) sim.step();
    expect(projectiles(sim)).toHaveLength(0);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
    expect(sim.world.has(archer, CurrentAtomic)).toBe(true); // the archer is mid-draw

    // One more step crosses the release frame: the arrow is now in flight - but it has NOT landed (it was
    // just loosed at the archer's cell, 8 tiles away), so the target is still at full health. No instant hit.
    sim.step();
    expect(projectiles(sim)).toHaveLength(1);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
  });

  it('rests at the bow for its launch tick, then advances one step per tick after it', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes - in band

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    expect(sim.world.get(shot, Position).x).toBe(fx.fromInt(0)); // the archer's own cell

    sim.step();
    expect(sim.world.get(shot, Position).x).toBe(FIRST_STEP); // and only now it flies
  });

  it('flies the map points times 8 over its speed, and strikes one tick short of it', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, SHOT_TILES, 0, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    const { launchTick, landTick } = sim.world.get(shot, Projectile);
    expect(landTick - launchTick).toBe(SHOT_LAND_TICKS);
    while (sim.tick < landTick - 1) sim.step();
    expect(sim.world.get(shot, Position).x).toBe(fx.fromInt(SHOT_TILES)); // held at the aim for one snapshot
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
    sim.step();
    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE);
  });
});

describe('projectiles - frozen flight chord + on-contact damage', () => {
  it('travels straight toward the target at the mapped speed (fixed-point, exact on a same-row shot)', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes - in band

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    const before = sim.world.get(shot, Position);
    const x0 = before.x;
    const y0 = before.y;
    // The launch point is frozen on the payload (the render's ballistic-arc chord start) - the ARCHER's
    // cell (0,0), where the shot also still rests on its launch tick.
    expect(sim.world.get(shot, Projectile).originX).toBe(fx.fromInt(0));
    expect(sim.world.get(shot, Projectile).originY).toBe(fx.fromInt(0));
    expect(sim.world.get(shot, Projectile).aimX).toBe(fx.fromInt(8));
    expect(sim.world.get(shot, Projectile).aimY).toBe(fx.fromInt(0));
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP); // in flight, not yet landed

    sim.step();
    const after = sim.world.get(shot, Position);
    // A due-east shot advances along x and never drifts off the target's row.
    expect(after.x).toBe(fx.add(x0, FIRST_STEP));
    expect(after.y).toBe(y0);
    expect(after.y).toBe(sim.world.get(target, Position).y);
    expect(sim.world.get(shot, Projectile).originX).toBe(fx.fromInt(0)); // origin stays frozen mid-flight
  });

  it('comes down where the target stood and misses a target that stepped away', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
    marksmanAt(sim, 0, 1);
    const target = fighterAt(sim, 8, 1, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    const releaseAim = { x: fx.fromInt(8), y: fx.fromInt(1) };
    expect(sim.world.get(shot, Projectile)).toMatchObject({ aimX: releaseAim.x, aimY: releaseAim.y });

    // A runner cannot bend the arrow: it lands on the release chord's end, where nobody stands any more.
    const moved = sim.world.mut(target, Position);
    moved.x = fx.fromInt(11);
    moved.y = fx.fromInt(2);
    let missedAt: ReturnType<typeof nodeOfPosition> | undefined;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      const event = sim.snapshot().events.find((candidate) => candidate.kind === 'projectileMissed');
      if (event?.kind === 'projectileMissed') missedAt = event.at;
    }

    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
    expect(missedAt).toEqual(nodeOfPosition(releaseAim.x, releaseAim.y));
  });

  it('strikes another enemy standing where it comes down, against its own armor', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
    marksmanAt(sim, 0, 1);
    const target = fighterAt(sim, 8, 1, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    sim.world.mut(target, Position).x = fx.fromInt(11);
    const bystander = fighterAt(sim, 8, 1, FRANK, IDLE);
    sim.world.add(bystander, Armor, { armorClass: CHAIN });
    let soundType: number | undefined;
    let wound: { damage: number; targetMaxHealth: number } | undefined;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      const event = sim.snapshot().events.find((candidate) => candidate.kind === 'projectileHit');
      if (event?.kind === 'projectileHit') {
        soundType = event.soundType;
        wound = event;
      }
    }

    expect(sim.world.get(bystander, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE_VS_CHAIN);
    expect(soundType).toBe(BOW_HIT_SOUND_VS_CHAIN);
    expect(wound).toMatchObject({ damage: BOW_DAMAGE_VS_CHAIN, targetMaxHealth: TARGET_HP });
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
  });

  it("strikes a wild animal standing where it comes down with the bow's animal column", () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
    marksmanAt(sim, 0, 1);
    const target = fighterAt(sim, 8, 1, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    sim.world.mut(target, Position).x = fx.fromInt(11);
    const beast = sim.world.create();
    sim.world.add(beast, Position, { x: fx.fromInt(8), y: fx.fromInt(1) });
    addWildlife(sim.world, beast, WOLF);
    sim.world.add(beast, Health, { hitpoints: TARGET_HP, max: TARGET_HP });
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) sim.step();

    expect(sim.world.get(beast, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE_VS_WILDLIFE);
  });

  it('passes over its own side where it comes down', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
    const archer = marksmanAt(sim, 0, 1);
    const target = fighterAt(sim, 8, 1, FRANK, IDLE);
    sim.world.add(archer, Owner, { player: 0 });

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    sim.world.mut(target, Position).x = fx.fromInt(11);
    const comrade = fighterAt(sim, 8, 1, VIKING, IDLE);
    sim.world.add(comrade, Owner, { player: 0 });
    let missed = false;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      if (sim.snapshot().events.some((ev) => ev.kind === 'projectileMissed')) missed = true;
    }

    expect(missed).toBe(true);
    expect(sim.world.get(comrade, Health).hitpoints).toBe(TARGET_HP);
  });

  it('spares an unowned comrade of its own tribe where it comes down', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
    marksmanAt(sim, 0, 1);
    const target = fighterAt(sim, 8, 1, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    sim.world.mut(target, Position).x = fx.fromInt(11);
    const comrade = fighterAt(sim, 8, 1, VIKING, IDLE);
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) sim.step();

    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sim.world.get(comrade, Health).hitpoints).toBe(TARGET_HP);
  });

  it('strikes an enemy building covering the node only when nobody stands there', () => {
    const struck = (bystanding: boolean) => {
      const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
      const archer = marksmanAt(sim, 0, 1);
      sim.world.add(archer, Owner, { player: 0 });
      const target = fighterAt(sim, 8, 1, FRANK, IDLE);
      sim.world.add(target, Owner, { player: 1 });

      stepToLaunch(sim);
      const shot = shotInFlight(sim);
      // Only this one shot is under test: the archer leaves, and its arrow still lands. A comrade far off
      // keeps two players on the map, so the combat pass the landing reads still runs.
      sim.world.destroy(archer);
      const comrade = fighterAt(sim, FAR_COMRADE_X, 1, VIKING, IDLE);
      sim.world.add(comrade, Owner, { player: 0 });
      sim.world.mut(target, Position).x = fx.fromInt(11);
      const house = sim.world.create();
      const { aimX, aimY } = sim.world.get(shot, Projectile);
      sim.world.add(house, Position, { x: aimX, y: aimY });
      sim.world.add(house, Building, { ...standingHouse(sim.content, HUT, FRANK), built: ONE, level: 0 });
      sim.world.add(house, Health, { hitpoints: TARGET_HP, max: TARGET_HP });
      sim.world.add(house, Owner, { player: 1 });
      const bystander = bystanding ? fighterAt(sim, 0, 0, FRANK, IDLE) : null;
      if (bystander !== null) {
        const at = sim.world.mut(bystander, Position);
        at.x = aimX;
        at.y = aimY;
        sim.world.add(bystander, Owner, { player: 1 });
      }
      let structure = false;
      for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
        sim.step();
        const event = sim.snapshot().events.find((candidate) => candidate.kind === 'projectileHit');
        if (event?.kind === 'projectileHit') structure = event.structure === true;
      }
      return {
        house: sim.world.get(house, Health).hitpoints,
        bystander: bystander === null ? null : sim.world.get(bystander, Health).hitpoints,
        structure,
      };
    };

    const empty = struck(false);
    expect(empty.house).toBe(TARGET_HP - BOW_DAMAGE_VS_HOUSE);
    expect(empty.structure).toBe(true);

    const crowded = struck(true);
    expect(crowded.house).toBe(TARGET_HP);
    expect(crowded.bystander).toBe(TARGET_HP - BOW_DAMAGE);
    expect(crowded.structure).toBe(false);
  });

  it('strikes the house its victim went into before it landed, when that house is an enemy one', () => {
    const houseAfter = (houseOwner: number) => {
      const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
      const archer = marksmanAt(sim, 0, 1);
      sim.world.add(archer, Owner, { player: 0 });
      const target = fighterAt(sim, 8, 1, FRANK, IDLE);
      sim.world.add(target, Owner, { player: 1 });

      stepToLaunch(sim);
      const shot = shotInFlight(sim);
      sim.world.destroy(archer);
      const comrade = fighterAt(sim, FAR_COMRADE_X, 1, VIKING, IDLE);
      sim.world.add(comrade, Owner, { player: 0 });
      // The house stands off the landing point: only its doorstep, where the victim went in, is under the shot.
      const house = sim.world.create();
      sim.world.add(house, Position, { x: fx.fromInt(8), y: fx.fromInt(0) });
      sim.world.add(house, Building, { ...standingHouse(sim.content, HUT, FRANK), built: ONE, level: 0 });
      sim.world.add(house, Health, { hitpoints: TARGET_HP, max: TARGET_HP });
      sim.world.add(house, Owner, { player: houseOwner });
      // The combat pass and the landing are driven directly, so no planner pass steps the victim back out.
      sim.step();
      sim.world.add(target, Resting, { at: house });
      const ctx = ctxOf(sim);
      sim.world.mut(shot, Projectile).landTick = ctx.tick;
      combatSystem(sim.world, ctx);
      projectileSystem(sim.world, ctx);
      expect(sim.world.isAlive(shot)).toBe(false);

      expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
      return sim.world.get(house, Health).hitpoints;
    };

    expect(houseAfter(1)).toBe(TARGET_HP - BOW_DAMAGE_VS_HOUSE);
    expect(houseAfter(0)).toBe(TARGET_HP);
  });

  it('deals damage only AFTER a multi-tick flight (no instant hit), then the projectile is spent', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes - in band

    stepToLaunch(sim);
    const launchTick = sim.tick;
    const shot = shotInFlight(sim);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);

    // Fly it until the blow lands (the target loses health), capturing the impact event and tick.
    let hitTick = -1;
    let hitEvent: { soundType?: number } | undefined;
    for (let i = 0; i < 30 && sim.world.get(target, Health).hitpoints === TARGET_HP; i++) {
      sim.step();
      hitEvent ??= sim.snapshot().events.find((ev) => ev.kind === 'projectileHit');
      if (sim.world.get(target, Health).hitpoints < TARGET_HP) hitTick = sim.tick;
    }

    expect(hitTick).toBeGreaterThan(launchTick + 1); // the arrow spent several ticks in flight - not instant
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE); // the column damage landed, with no experience on an arrow
    // A projectileHit was announced for render/audio, carrying the impact the bow lists for a bare target.
    expect(hitEvent?.soundType).toBe(BOW_HIT_SOUND);
    expect(hitEvent).toMatchObject({ damage: BOW_DAMAGE, targetMaxHealth: TARGET_HP });
    expect(sim.world.isAlive(shot)).toBe(false); // the spent arrow was destroyed on impact
  });

  it('earns its shooter 1/2 point per second of his own attack clip when it lands', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    const archer = marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE);
    stepToLaunch(sim);
    for (let i = 0; i < 30 && sim.world.get(target, Health).hitpoints === TARGET_HP; i++) sim.step();
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE);
    const units = sim.world.get(archer, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
    expect(units - fightUnitsOfPoints(MARKSMAN_POINTS)).toBe(marksmanShotGain());
  });

  it('trains its shooter nothing when it lands on a script-shielded victim', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    const archer = marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE);
    setMissionBehaviour(sim.world, target, MISSION_BEHAVIOUR.INVULNERABLE, true);
    stepToLaunch(sim);
    let hit = false;
    for (let i = 0; i < 30 && !hit; i++) {
      sim.step();
      hit = sim.events.current().some((event) => event.kind === 'projectileHit');
    }
    expect(hit).toBe(true);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
    const units = sim.world.get(archer, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
    expect(units).toBe(fightUnitsOfPoints(MARKSMAN_POINTS));
  });

  it("earns a struck person 1/2 point per second of a tower shot's cadence", () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    const tower = sim.world.create(); // a shooter with no identity of its own, as a building is
    const victim = fighterAt(sim, 8, 0, VIKING, IDLE);
    const aim = sim.world.get(victim, Position);
    const shot = sim.world.create();
    sim.world.add(shot, Position, { x: aim.x, y: aim.y });
    sim.world.add(shot, Projectile, {
      source: tower,
      target: victim,
      player: null,
      hitSelf: false,
      area: false,
      damage: { '0': BOW_DAMAGE },
      hitSounds: {},
      weaponMainType: null,
      blowTicks: SHELTER_SHOT_PERIOD_TICKS,
      missSounds: {},
      munitionType: ARROW,
      originX: fx.fromInt(0),
      originY: fx.fromInt(0),
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: sim.tick,
      landTick: sim.tick + 1,
      impact: null,
    });
    sim.step();
    expect(sim.world.get(victim, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE);
    const units = sim.world.get(victim, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
    const cadence = SHELTER_SHOT_PERIOD_TICKS / TICKS_PER_SECOND;
    expect(units / FIGHT_EXPERIENCE_UNITS_PER_POINT).toBe(cadence * TAKEN_POINTS_PER_SECOND);
  });

  it('snapshots the arrow at its aim before resolving contact', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE);

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    for (let i = 0; i < 20 && sim.world.get(shot, Position).x !== fx.fromInt(8); i++) sim.step();

    expect(sim.world.isAlive(shot)).toBe(true);
    expect(sim.world.get(shot, Position)).toEqual({ x: fx.fromInt(8), y: fx.fromInt(0) });
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);

    sim.step();
    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE);
  });
});

describe('projectiles - aim', () => {
  it('a hero shoots true however green, where a novice strays', () => {
    const aims = (jobType: number) => {
      const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 3) });
      const shooter = fighterAt(sim, 0, 1, VIKING, jobType);
      if (jobType === HERO) makeHeroOf(sim.world, sim.content, shooter, HERO);
      fighterAt(sim, 9, 1, FRANK, IDLE);
      const seen = new Set<Entity>();
      const offMark: boolean[] = [];
      for (let i = 0; i < AIM_SAMPLE_TICKS; i++) {
        sim.step();
        for (const p of projectiles(sim)) {
          if (seen.has(p)) continue;
          seen.add(p);
          const { aimX, aimY } = sim.world.get(p, Projectile);
          offMark.push(aimX !== fx.fromInt(9) || aimY !== fx.fromInt(1));
        }
      }
      return offMark;
    };

    const hero = aims(HERO);
    expect(hero.length).toBeGreaterThan(AIM_MIN_SHOTS);
    expect(hero.every((off) => !off)).toBe(true);
    expect(aims(ARCHER).some((off) => off)).toBe(true);
  });
});

describe('projectiles - expiry + dead zone', () => {
  it('thuds like a miss when the armor takes the whole arrow', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    const archer = marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE);
    sim.world.add(target, Armor, { armorClass: PROOF_CHAIN });

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    let sawMiss = false;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      if (sim.snapshot().events.some((ev) => ev.kind === 'projectileHit'))
        throw new Error('a silent hit sounded');
      if (sim.snapshot().events.some((ev) => ev.kind === 'projectileMissed')) sawMiss = true;
    }
    expect(sawMiss).toBe(true);
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP);
    expect(sim.world.get(archer, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL)).toBe(
      fightUnitsOfPoints(MARKSMAN_POINTS),
    );
  });

  it('comes down in the dirt when its target leaves the world mid-flight', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes - in band

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    sim.world.destroy(target);
    let sawMiss = false;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      if (sim.snapshot().events.some((ev) => ev.kind === 'projectileMissed')) sawMiss = true;
    }

    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sawMiss).toBe(true);
  });

  it('lands in the dirt where the mark fell, instead of evaporating in mid-air', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 8, 0, FRANK, IDLE); // 16 nodes - in band

    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    // The mark drops (0 hitpoints) with the arrow still well short of it, the way it does when an earlier
    // shot of the same volley kills the man everyone is loosing at.
    sim.world.mut(target, Health).hitpoints = 0;
    sim.step();
    expect(sim.world.isAlive(shot)).toBe(true);

    let sawMiss = false;
    for (let i = 0; i < 20 && sim.world.isAlive(shot); i++) {
      sim.step();
      if (sim.snapshot().events.some((ev) => ev.kind === 'projectileMissed')) sawMiss = true;
    }
    expect(sim.world.isAlive(shot)).toBe(false);
    expect(sawMiss).toBe(true);
    expect(sim.snapshot().events.some((ev) => ev.kind === 'projectileHit')).toBe(false);
  });

  it('does not shoot an enemy inside the bow dead zone (closer than minRange)', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(12, 1) });
    const archer = marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, 1, 0, FRANK, IDLE); // 2 nodes < minRange 3 - in the dead zone

    for (let i = 0; i < 20; i++) sim.step();

    expect(sim.world.has(archer, CurrentAtomic)).toBe(false); // no draw was ever started
    expect(projectiles(sim)).toHaveLength(0); // and nothing was loosed
    expect(sim.world.get(target, Health).hitpoints).toBe(TARGET_HP); // the target is untouched
  });
});

describe('projectiles - area shots', () => {
  const CATAPULT_DAMAGE = 800;
  const AIM = { hx: 16, hy: 4 } as const;

  /** A catapult stone already in flight from `shooter`, landing on {@link AIM} next tick. */
  function stone(sim: Simulation, shooter: Entity, target: Entity, hitSelf: boolean): Entity {
    const from = sim.world.get(shooter, Position);
    const aim = positionOfNode(AIM.hx, AIM.hy);
    const p = sim.world.create();
    sim.world.add(p, Position, { x: aim.x, y: aim.y });
    sim.world.add(p, Projectile, {
      source: shooter,
      target,
      player: null,
      hitSelf,
      area: true,
      damage: { '0': CATAPULT_DAMAGE },
      hitSounds: {},
      weaponMainType: null,
      blowTicks: BOW_LEN,
      missSounds: {},
      munitionType: 2,
      originX: from.x,
      originY: from.y,
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: sim.tick,
      landTick: sim.tick + 1,
      impact: null,
    });
    return p;
  }

  function onNode(sim: Simulation, node: { hx: number; hy: number }, tribe: number): Entity {
    const e = fighterAt(sim, 0, 0, tribe, IDLE);
    sim.world.mut(e, Position).x = positionOfNode(node.hx, node.hy).x;
    sim.world.mut(e, Position).y = positionOfNode(node.hx, node.hy).y;
    return e;
  }

  it('strikes everything on the landing point and its six neighbours, and nothing further', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const ring = [AIM, ...hexNeighboursOf(AIM.hx, AIM.hy)].map((node) => onNode(sim, node, FRANK));
    const beyond = onNode(sim, { hx: AIM.hx + 2, hy: AIM.hy }, FRANK);
    const [centre] = ring;
    if (centre === undefined) throw new Error('no centre victim');
    stone(sim, shooter, centre, false);
    sim.step();
    for (const e of ring) expect(sim.world.get(e, Health).hitpoints).toBe(TARGET_HP - CATAPULT_DAMAGE);
    expect(sim.world.get(beyond, Health).hitpoints).toBe(TARGET_HP);
  });

  it('trains its shooter once, however many it strikes', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const ring = [AIM, ...hexNeighboursOf(AIM.hx, AIM.hy)].map((node) => onNode(sim, node, FRANK));
    const [centre] = ring;
    if (centre === undefined) throw new Error('no centre victim');
    const p = stone(sim, shooter, centre, false);
    sim.world.mut(p, Projectile).weaponMainType = BOW_MAIN_TYPE;
    sim.step();
    const bow = sim.world.get(shooter, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
    expect(bow - fightUnitsOfPoints(MARKSMAN_POINTS)).toBe(marksmanShotGain());
  });

  const WOOD = 1;
  const TREE_WOOD = 3;
  const CHOP_ATOMIC = 24;

  function treeOn(sim: Simulation, node: { hx: number; hy: number }): Entity {
    const tree = sim.world.create();
    sim.world.add(tree, Position, positionOfNode(node.hx, node.hy));
    sim.world.add(tree, Resource, { goodType: WOOD, remaining: TREE_WOOD, harvestAtomic: CHOP_ATOMIC });
    stampResourceFootprintData(sim.world, tree, anchorOnlyFootprint());
    sim.world.add(tree, Felling, { chops: 0 });
    return tree;
  }

  it('fells every tree on the landing point and its six neighbours in one stone, and nothing further', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const ring = [AIM, ...hexNeighboursOf(AIM.hx, AIM.hy)].map((node) => treeOn(sim, node));
    const beyond = treeOn(sim, { hx: AIM.hx + 2, hy: AIM.hy });
    stone(sim, shooter, ring[0] ?? beyond, false);
    sim.step();
    for (const tree of ring) expect(sim.world.isAlive(tree)).toBe(false);
    expect(sim.world.isAlive(beyond)).toBe(true);
    const trunks = [...sim.world.query(GroundDrop, Stockpile)];
    expect(trunks).toHaveLength(ring.length);
    for (const trunk of trunks) expect(sim.world.get(trunk, Stockpile).amounts.get(WOOD)).toBe(TREE_WOOD);
    expect([...sim.world.query(Stump)]).toHaveLength(ring.length);
    const events = sim.snapshot().events;
    expect(events.filter((ev) => ev.kind === 'resourceFelled')).toHaveLength(ring.length);
    // A falling tree is no hit: the stone still thuds and trains nobody.
    expect(events.some((ev) => ev.kind === 'projectileMissed')).toBe(true);
    expect(sim.world.get(shooter, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL)).toBe(
      fightUnitsOfPoints(MARKSMAN_POINTS),
    );
  });

  it('clears a tree too young to fell without a trunk, a stump or a regrowth', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const sapling = treeOn(sim, AIM);
    sim.world.mut(sapling, Resource).remaining = 0;
    stone(sim, shooter, sapling, false);
    sim.step();
    expect(sim.world.isAlive(sapling)).toBe(false);
    expect([...sim.world.query(GroundDrop, Stockpile)]).toHaveLength(0);
    expect([...sim.world.query(Stump)]).toHaveLength(0);
    expect([...sim.world.query(Regrowth)]).toHaveLength(0);
  });

  it('leaves trees standing under a shot that is not an area shot', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const tree = treeOn(sim, AIM);
    const p = stone(sim, shooter, tree, false);
    sim.world.mut(p, Projectile).area = false;
    sim.step();
    expect(sim.world.isAlive(tree)).toBe(true);
  });

  it('strikes its own side only when the weapon hits itself', () => {
    for (const hitSelf of [false, true]) {
      const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
      const shooter = marksmanAt(sim, 0, 0);
      const enemy = onNode(sim, AIM, FRANK);
      const comrade = onNode(sim, { hx: AIM.hx + 1, hy: AIM.hy }, VIKING);
      stone(sim, shooter, enemy, hitSelf);
      sim.step();
      expect(sim.world.get(enemy, Health).hitpoints).toBe(TARGET_HP - CATAPULT_DAMAGE);
      expect(sim.world.get(comrade, Health).hitpoints).toBe(
        hitSelf ? TARGET_HP - CATAPULT_DAMAGE : TARGET_HP,
      );
    }
  });

  it("names the shooter's side on each hit and marks its own side's as collateral", () => {
    const OWN = 0;
    const FOE = 1;
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const enemy = onNode(sim, AIM, FRANK);
    const comrade = onNode(sim, { hx: AIM.hx + 1, hy: AIM.hy }, VIKING);
    sim.world.add(shooter, Owner, { player: OWN });
    sim.world.add(enemy, Owner, { player: FOE });
    sim.world.add(comrade, Owner, { player: OWN });
    const p = stone(sim, shooter, enemy, true);
    sim.world.mut(p, Projectile).player = OWN;
    sim.step();
    const hits = sim.snapshot().events.flatMap((ev) => (ev.kind === 'projectileHit' ? [ev] : []));
    expect(hits.map((ev) => [ev.target, ev.shooterPlayer, ev.collateral])).toEqual([
      [enemy, OWN, undefined],
      [comrade, OWN, true],
    ]);
  });
});

describe('projectiles - a lobby peace', () => {
  it('spares a peace partner where a stone lands after its shooter is gone, under a weapon that hits itself', () => {
    const OWN = 0;
    const PARTNER = 1;
    const FOE = 2;
    const PEACE_UNTIL = 1000;
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const enemy = fighterAt(sim, 8, 2, FRANK, IDLE);
    const partner = fighterAt(sim, 8, 2, FRANK, IDLE);
    sim.world.add(enemy, Owner, { player: FOE });
    sim.world.add(partner, Owner, { player: PARTNER });
    setPeaceTime(sim.world, sim.tick, PEACE_UNTIL, [OWN, PARTNER]);
    const aim = sim.world.get(enemy, Position);
    const p = sim.world.create();
    sim.world.add(p, Position, { x: aim.x, y: aim.y });
    sim.world.add(p, Projectile, {
      source: shooter,
      target: enemy,
      player: OWN,
      hitSelf: true,
      area: true,
      damage: { '0': BOW_DAMAGE },
      hitSounds: {},
      weaponMainType: null,
      blowTicks: BOW_LEN,
      missSounds: {},
      munitionType: ARROW,
      originX: fx.fromInt(0),
      originY: fx.fromInt(0),
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: sim.tick,
      landTick: sim.tick + 1,
      impact: null,
    });
    sim.world.destroy(shooter);
    sim.step();
    expect(sim.world.get(enemy, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE);
    expect(sim.world.get(partner, Health).hitpoints).toBe(TARGET_HP);
  });
});

describe('projectiles - the damage rules', () => {
  it("lands at its side's damage rule after its shooter is gone", () => {
    const AI_SEAT = 0;
    const AI_DAMAGE_PCT = 50;
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    setCustomRules(sim.world, { aiDamagePct: AI_DAMAGE_PCT, aiSeats: [AI_SEAT] });
    const shooter = marksmanAt(sim, 0, 0);
    const enemy = fighterAt(sim, 8, 2, FRANK, IDLE);
    const aim = sim.world.get(enemy, Position);
    const p = sim.world.create();
    sim.world.add(p, Position, { x: aim.x, y: aim.y });
    sim.world.add(p, Projectile, {
      source: shooter,
      target: enemy,
      player: AI_SEAT,
      hitSelf: false,
      area: false,
      damage: { '0': BOW_DAMAGE },
      hitSounds: {},
      weaponMainType: null,
      blowTicks: BOW_LEN,
      missSounds: {},
      munitionType: ARROW,
      originX: fx.fromInt(0),
      originY: fx.fromInt(0),
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: sim.tick,
      landTick: sim.tick + 1,
      impact: null,
    });
    sim.world.destroy(shooter);
    sim.step();
    expect(sim.world.get(enemy, Health).hitpoints).toBe(TARGET_HP - (BOW_DAMAGE * AI_DAMAGE_PCT) / 100);
  });
});

describe('projectiles - the first thing on the landing point', () => {
  it('strikes the victim loosed at, else the lowest-id man there, never two', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 6) });
    const shooter = marksmanAt(sim, 0, 0);
    const first = fighterAt(sim, 8, 2, FRANK, IDLE);
    const second = fighterAt(sim, 8, 2, FRANK, IDLE);
    const aim = sim.world.get(first, Position);
    const shot = sim.world.create();
    sim.world.add(shot, Position, { x: aim.x, y: aim.y });
    sim.world.add(shot, Projectile, {
      source: shooter,
      target: second,
      player: null,
      hitSelf: false,
      area: false,
      damage: { '0': BOW_DAMAGE },
      hitSounds: {},
      weaponMainType: null,
      blowTicks: BOW_LEN,
      missSounds: {},
      munitionType: ARROW,
      originX: fx.fromInt(0),
      originY: fx.fromInt(0),
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: sim.tick,
      landTick: sim.tick + 1,
      impact: null,
    });
    sim.step();
    expect(sim.world.get(second, Health).hitpoints).toBe(TARGET_HP - BOW_DAMAGE); // the one loosed at
    expect(sim.world.get(first, Health).hitpoints).toBe(TARGET_HP);
  });
});

describe('projectiles - a standing bow shoots whatever enters its reach', () => {
  /** 20 map points on a row: past the 18 a defender guards and a soldier sights, at the bow's farthest. */
  const FAR_TILES = 10;

  it.each([MILITARY_MODE.DEFEND, MILITARY_MODE.ATTACK])(
    'shoots from where it stands under stance %s',
    (mode) => {
      const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
      const archer = marksmanAt(sim, 0, 0);
      sim.world.add(archer, Owner, { player: 0 });
      sim.world.add(archer, Stance, { mode, anchorCell: null });
      const target = fighterAt(sim, FAR_TILES, 0, FRANK, IDLE);
      sim.world.add(target, Owner, { player: 1 });
      stepToLaunch(sim);
      expect(projectiles(sim)).toHaveLength(1);
      expect(sim.world.has(archer, MoveGoal)).toBe(false);
    },
  );
});

describe('projectiles - the standoff an archer closes to', () => {
  it('walks in to (2 * max - min) / 2 nodes of a far target, not only to its farthest shot', () => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(28, 1) });
    const archer = marksmanAt(sim, 0, 0);
    sim.world.add(archer, Owner, { player: 0 });
    const target = fighterAt(sim, 15, 0, FRANK, IDLE); // 30 nodes, past the bow's 20
    sim.world.add(target, Owner, { player: 1 });
    sim.world.add(archer, AttackOrder, { target });
    for (let i = 0; i < 3 && !sim.world.has(archer, MoveGoal); i++) sim.step();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapless sim');
    const goal = terrain.coordsOf(sim.world.get(archer, MoveGoal).cell);
    const standoff = (2 * BOW_MAX - BOW_MIN) >> 1;
    expect(Math.abs(nodeOfPosition(fx.fromInt(15), fx.fromInt(0)).hx - goal.x)).toBe(standoff);
  });
});

it.each([false, true])(
  'preserves projectile impact cues while reporting the capped wound (invulnerable=%s)',
  (protectedBody) => {
    const sim = new Simulation({ seed: 1, content: content(), map: grassMap(24, 1) });
    marksmanAt(sim, 0, 0);
    const target = fighterAt(sim, SHOT_TILES, 0, FRANK, IDLE);
    sim.world.mut(target, Health).hitpoints = 1;
    if (protectedBody) setMissionBehaviour(sim.world, target, MISSION_BEHAVIOUR.INVULNERABLE, true);
    stepToLaunch(sim);
    const shot = shotInFlight(sim);
    const landTick = sim.world.get(shot, Projectile).landTick;
    while (sim.tick < landTick - 1) sim.step();
    sim.world.mut(target, Health).hitpoints = 1;
    sim.step();
    expect(sim.events.current().find((event) => event.kind === 'projectileHit')).toMatchObject({
      damage: protectedBody ? 0 : 2, // the final tick regenerates 1 HP before the arrow lands
      targetMaxHealth: TARGET_HP,
      soundType: BOW_HIT_SOUND,
    });
    expect(sim.events.current().some((event) => event.kind === 'projectileMissed')).toBe(false);
    expect(sim.world.isAlive(target)).toBe(protectedBody);
  },
);
