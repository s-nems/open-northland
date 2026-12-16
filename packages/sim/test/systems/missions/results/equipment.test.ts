import { MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  Equipment,
  ensureEquipment,
  Health,
  Hero,
  JobAssignment,
  MISC_EQUIP_SLOTS,
  Owner,
  Position,
  Settler,
  Stance,
  setMissionBehaviour,
} from '../../../../src/components/index.js';
import { fx, ONE } from '../../../../src/core/fixed.js';
import { Rng } from '../../../../src/core/rng.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { CIVILIST_JOB } from '../../../../src/systems/lifecycle/ageclass.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import {
  equipScriptedHumans,
  replaceScriptedWeapon,
} from '../../../../src/systems/missions/results/equipment.js';
import { MILITARY_MODE, playedJobOf, WEAPON_MAIN_TYPE } from '../../../../src/systems/readviews/index.js';
import { wieldWeaponGoodInPlace } from '../../../../src/systems/settlers/atomics/effects/goods/weapon-class.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { SOLDIER, scriptedSim, spawn, VIKING, WOODCUTTER } from '../support.js';

const GROUP = 61;
const OWNER = 0;
/** Fixture goods: chain armour, mead, a small healing draught and wood, which no slot takes. */
const MAIL = 18;
const MEAD = 13;
const HEAL = 16;
const WOOD = 1;
/** A short and a long bow, each arming a bowman class of its own. */
const BOW = 90;
const BOWMAN = 40;
const BOW_WEAPON = 90;
const LONG_BOW = 91;
const LONG_BOWMAN = 41;
const LONG_BOW_WEAPON = 91;
/** A tower whose one post is the short bowman's. */
const TOWER = 92;
/** One tick places the fixture. */
const SETUP_TICKS = 1;
/** Members a share line runs over, enough that a share of half reaches some and misses some. */
const SHARED_GROUP = 12;
const HALF_PCT = 50;
/** Any named hero; the swap reads only that he is one. */
const HERO = 1;

/** The fixture with the two bowmen armed by their bows and the tower, which the shared one lists none
 *  of. */
function content() {
  const base = testContent();
  const bow = (typeId: number, id: string) => ({ typeId, id, weight: 0, equip: { category: 'weapon' } });
  const bowman = (typeId: number, id: string) => ({
    typeId,
    id,
    plays: { profession: SOLDIER, armed: true },
  });
  const weapon = (typeId: number, id: string, jobType: number, goodType: number) => ({
    typeId,
    id,
    tribeType: VIKING,
    jobType,
    goodType,
    mainType: WEAPON_MAIN_TYPE.BOW,
    minRange: 1,
    maxRange: 2,
  });
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, bow(BOW, 'bow_short'), bow(LONG_BOW, 'bow_long')],
      jobs: [...base.jobs, bowman(BOWMAN, 'soldier_bow_short'), bowman(LONG_BOWMAN, 'soldier_bow_long')],
      weapons: [
        ...base.weapons,
        weapon(BOW_WEAPON, 'viking_bow_short', BOWMAN, BOW),
        weapon(LONG_BOW_WEAPON, 'viking_bow_long', LONG_BOWMAN, LONG_BOW),
      ],
      buildings: [
        ...base.buildings,
        {
          typeId: TOWER,
          id: 'tower',
          kind: 'tower',
          workers: [{ jobType: SOLDIER, count: 1, weaponGood: BOW }],
          footprint: { blocked: [{ dx: 0, dy: 0 }], door: { dx: 2, dy: 0 } },
        },
      ],
    }),
  );
}

/** A woman of the group, the civilian of her sex. */
const WOMAN = { job: CIVILIST_JOB, female: true } as const;

/** The world after setup, with the people `jobs` of the group placed in that order and one man outside it. */
function placed(jobs: readonly (number | typeof WOMAN)[]): { sim: Simulation; people: Entity[] } {
  const sim = scriptedSim([], content());
  for (const job of jobs) {
    const person = typeof job === 'number' ? { job } : job;
    spawn(sim, { player: OWNER, ...person, missionId: GROUP });
  }
  spawn(sim, { player: OWNER, job: SOLDIER });
  sim.run(SETUP_TICKS);
  const people = [...sim.world.query(Settler)].sort((a, b) => a - b);
  return { sim, people };
}

/** A pass over the world of `sim`, which keeps the opcodes it reported failing in `failed`. */
function passOf(sim: Simulation, failed: string[]): MissionPass {
  return {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    movedPlaces: [],
    clock: 0,
    report: () => {},
    reportFailed: (_, opcode) => failed.push(opcode),
    checking: new Set(),
    halted: false,
  };
}

/** Run the line for each of `goods` in one pass, with `sharePct` where given, and the opcodes it
 *  reported failing. */
function equip(sim: Simulation, goods: readonly number[], sharePct?: number): string[] {
  const failed: string[] = [];
  const pass = passOf(sim, failed);
  for (const good of goods)
    equipScriptedHumans(pass, 0, {
      opcode: 'EquipHumans',
      humanId: GROUP,
      good,
      ...(sharePct === undefined ? {} : { sharePct }),
    });
  return failed;
}

/** Run the weapon replacement of the group once, and the opcodes it reported failing. */
function replace(sim: Simulation, weapon: number, newWeapon: number): string[] {
  const failed: string[] = [];
  replaceScriptedWeapon(passOf(sim, failed), 0, {
    opcode: 'ReplaceHumansWeapon',
    humanId: GROUP,
    weapon,
    newWeapon,
  });
  return failed;
}

const held = (sim: Simulation, e: Entity) => {
  const equipment = sim.world.tryGet(e, Equipment);
  return {
    armor: equipment?.armor?.goodType ?? null,
    misc: (equipment?.misc ?? []).flatMap((slot) => (slot === null ? [] : [slot.goodType])),
  };
};

const weaponOf = (sim: Simulation, e: Entity) => sim.world.tryGet(e, Equipment)?.weapon?.goodType ?? null;

describe('EquipHumans', () => {
  it("gives the group's living members the good in its slot, as each may hold it, and nobody else, drawing nothing", () => {
    const { sim, people } = placed([SOLDIER, WOODCUTTER, WOMAN, SOLDIER]);
    const [soldier, woodcutter, woman, dying, outsider] = people;
    if (soldier === undefined || woodcutter === undefined || woman === undefined) throw new Error('unplaced');
    if (dying === undefined || outsider === undefined) throw new Error('unplaced');
    sim.world.mut(dying, Health).hitpoints = 0;
    const stream = sim.rng.getState();
    expect(equip(sim, [MAIL, MEAD])).toEqual([]);
    expect(held(sim, soldier)).toEqual({ armor: MAIL, misc: [MEAD] });
    // A civilian wears no armour; a woman takes nothing, nor one whose life is gone.
    expect(held(sim, woodcutter)).toEqual({ armor: null, misc: [MEAD] });
    expect(held(sim, woman)).toEqual({ armor: null, misc: [] });
    expect(held(sim, dying)).toEqual({ armor: null, misc: [] });
    expect(held(sim, outsider)).toEqual({ armor: null, misc: [] });
    expect(sim.rng.getState()).toBe(stream);
  });

  it('with a share, draws once for each member who could take the good and gives it to some of them', () => {
    const soldiers = new Array<number>(SHARED_GROUP).fill(SOLDIER);
    const { sim, people } = placed([...soldiers, WOMAN, SOLDIER]);
    const group = people.slice(0, SHARED_GROUP + 2);
    const dying = group.at(-1);
    if (dying === undefined) throw new Error('unplaced');
    sim.world.mut(dying, Health).hitpoints = 0;
    // A twin of the match's generator at its stream position, whatever seed it is made with.
    const expected = new Rng(0);
    expected.setState(sim.rng.getState());
    for (let draw = 0; draw < SHARED_GROUP; draw++) expected.next();

    expect(equip(sim, [MAIL], HALF_PCT)).toEqual([]);
    // The woman and the dead man could take nothing, so they draw nothing.
    expect(sim.rng.getState()).toBe(expected.getState());
    const armed = group.filter((e) => held(sim, e).armor === MAIL).length;
    expect(armed).toBeGreaterThan(0);
    expect(armed).toBeLessThan(SHARED_GROUP);
  });

  it('puts a carried good in the first free place and gives none past the last', () => {
    const goods = new Array<number>(MISC_EQUIP_SLOTS).fill(MEAD);
    const { sim, people } = placed([SOLDIER]);
    equip(sim, [...goods, HEAL]);
    const [soldier] = people;
    if (soldier === undefined) throw new Error('unplaced');
    expect(held(sim, soldier).misc).toEqual(goods);
  });

  it('acts on nobody and says so for a good no slot takes', () => {
    const { sim, people } = placed([SOLDIER]);
    expect(equip(sim, [WOOD])).toEqual(['EquipHumans']);
    const [soldier] = people;
    if (soldier === undefined) throw new Error('unplaced');
    expect(sim.world.has(soldier, Equipment)).toBe(false);
  });

  it('arms a soldier with a weapon of another class, his class following it, and keeps his stance and post', () => {
    const { sim, people } = placed([SOLDIER]);
    const [soldier] = people;
    if (soldier === undefined) throw new Error('unplaced');
    const post = sim.world.get(soldier, Stance).anchorCell;
    sim.world.mut(soldier, Stance).mode = MILITARY_MODE.IGNORE;
    expect(equip(sim, [BOW])).toEqual([]);
    expect(sim.world.get(soldier, Settler).jobType).toBe(SOLDIER);
    expect(playedJobOf(sim.world, sim.content, soldier)).toBe(BOWMAN);
    expect(sim.world.get(soldier, Equipment).weapon?.goodType).toBe(BOW);
    expect(sim.world.get(soldier, Stance)).toEqual({ mode: MILITARY_MODE.IGNORE, anchorCell: post });
  });
});

describe('the hero glow', () => {
  it('keeps what a glowing soldier was placed with, his weapon included, while the rest of his group changes', () => {
    const { sim, people } = placed([SOLDIER, SOLDIER]);
    const [champion, soldier] = people;
    if (champion === undefined || soldier === undefined) throw new Error('unplaced');
    for (const e of [champion, soldier]) {
      ensureEquipment(sim.world, e);
      wieldWeaponGoodInPlace(sim.world, ctxOf(sim), e, BOW);
    }
    setMissionBehaviour(sim.world, champion, MISSION_BEHAVIOUR.GLOWS, true);
    equip(sim, [MAIL, MEAD]);
    replace(sim, BOW, LONG_BOW);
    expect([held(sim, champion), weaponOf(sim, champion)]).toEqual([{ armor: null, misc: [] }, BOW]);
    expect([held(sim, soldier), weaponOf(sim, soldier)]).toEqual([{ armor: MAIL, misc: [MEAD] }, LONG_BOW]);
  });
});

describe('ReplaceHumansWeapon', () => {
  /** The group's two soldiers, the first armed with the short bow, the second with nothing. */
  function bowAndBare(): { sim: Simulation; bowman: Entity; bare: Entity } {
    const { sim, people } = placed([SOLDIER, SOLDIER]);
    const [bowman, bare] = people;
    if (bowman === undefined || bare === undefined) throw new Error('unplaced');
    ensureEquipment(sim.world, bowman);
    wieldWeaponGoodInPlace(sim.world, ctxOf(sim), bowman, BOW);
    return { sim, bowman, bare };
  }

  it('trades the weapon for a fresh new one, his class following it, keeping his stance, and leaves another weapon', () => {
    const { sim, bowman, bare } = bowAndBare();
    const post = sim.world.get(bowman, Stance).anchorCell;
    sim.world.mut(bowman, Stance).mode = MILITARY_MODE.IGNORE;
    expect(replace(sim, BOW, LONG_BOW)).toEqual([]);
    expect(sim.world.get(bowman, Settler).jobType).toBe(SOLDIER);
    expect(playedJobOf(sim.world, sim.content, bowman)).toBe(LONG_BOWMAN);
    expect(sim.world.get(bowman, Equipment).weapon).toEqual({ goodType: LONG_BOW, degreeOfUse: 0 });
    expect(sim.world.get(bowman, Stance)).toEqual({ mode: MILITARY_MODE.IGNORE, anchorCell: post });
    expect(weaponOf(sim, bare)).toBeNull();
  });

  it('leaves the weapon of a man posted to a tower, whose post takes his class alone', () => {
    const { sim, bowman } = bowAndBare();
    const tower = sim.world.create();
    sim.world.add(tower, Position, { x: fx.fromInt(1), y: fx.fromInt(1) });
    sim.world.add(tower, Building, { ...standingHouse(sim.content, TOWER, VIKING), built: ONE, level: 0 });
    sim.world.add(tower, Owner, { player: OWNER });
    sim.world.add(bowman, JobAssignment, { workplace: tower });
    expect(replace(sim, BOW, LONG_BOW)).toEqual([]);
    expect(weaponOf(sim, bowman)).toBe(BOW);
    expect(sim.world.get(bowman, JobAssignment).workplace).toBe(tower);
  });

  it('leaves the weapon of a hero, whose class keeps its arms', () => {
    const { sim, bowman } = bowAndBare();
    sim.world.add(bowman, Hero, { hero: HERO });
    expect(replace(sim, BOW, LONG_BOW)).toEqual([]);
    expect(weaponOf(sim, bowman)).toBe(BOW);
  });

  it('acts on nobody and says so for a good that is no weapon', () => {
    const { sim, bowman } = bowAndBare();
    expect(replace(sim, BOW, MAIL)).toEqual(['ReplaceHumansWeapon']);
    expect(weaponOf(sim, bowman)).toBe(BOW);
  });
});
