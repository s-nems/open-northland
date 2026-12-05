import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Equipment, Health, MISC_EQUIP_SLOTS, Settler, Stance } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { CIVILIST_JOB } from '../../../../src/systems/lifecycle/ageclass.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import { equipScriptedHumans } from '../../../../src/systems/missions/results/equipment.js';
import { MILITARY_MODE, playedJobOf, WEAPON_MAIN_TYPE } from '../../../../src/systems/readviews/index.js';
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
/** A bow that arms a bowman, a class of its own. */
const BOW = 90;
const BOWMAN = 40;
const BOW_WEAPON = 90;
/** One tick places the fixture. */
const SETUP_TICKS = 1;

/** The fixture with a bowman armed by a bow, which the shared one lists none of. */
function content() {
  const base = testContent();
  return parseContentSet({
    ...base,
    goods: [...base.goods, { typeId: BOW, id: 'bow_short', weight: 0, equip: { category: 'weapon' } }],
    jobs: [
      ...base.jobs,
      { typeId: BOWMAN, id: 'soldier_bow_short', plays: { profession: SOLDIER, armed: true } },
    ],
    weapons: [
      ...base.weapons,
      {
        typeId: BOW_WEAPON,
        id: 'viking_bow_short',
        tribeType: VIKING,
        jobType: BOWMAN,
        goodType: BOW,
        mainType: WEAPON_MAIN_TYPE.BOW,
        minRange: 1,
        maxRange: 2,
      },
    ],
  });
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

/** Run the line for each of `goods` in one pass, and the opcodes it reported failing. */
function equip(sim: Simulation, goods: readonly number[]): string[] {
  const failed: string[] = [];
  const pass: MissionPass = {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    clock: 0,
    report: () => {},
    reportFailed: (_, opcode) => failed.push(opcode),
    checking: new Set(),
    halted: false,
  };
  for (const good of goods) equipScriptedHumans(pass, 0, GROUP, good);
  return failed;
}

const held = (sim: Simulation, e: Entity) => {
  const equipment = sim.world.tryGet(e, Equipment);
  return {
    armor: equipment?.armor?.goodType ?? null,
    misc: (equipment?.misc ?? []).flatMap((slot) => (slot === null ? [] : [slot.goodType])),
  };
};

describe('EquipHumans', () => {
  it("gives the group's living members the good in its slot, as each may hold it, and nobody else", () => {
    const { sim, people } = placed([SOLDIER, WOODCUTTER, WOMAN, SOLDIER]);
    const [soldier, woodcutter, woman, dying, outsider] = people;
    if (soldier === undefined || woodcutter === undefined || woman === undefined) throw new Error('unplaced');
    if (dying === undefined || outsider === undefined) throw new Error('unplaced');
    sim.world.mut(dying, Health).hitpoints = 0;
    expect(equip(sim, [MAIL, MEAD])).toEqual([]);
    expect(held(sim, soldier)).toEqual({ armor: MAIL, misc: [MEAD] });
    // A civilian wears no armour; a woman takes nothing, nor one whose life is gone.
    expect(held(sim, woodcutter)).toEqual({ armor: null, misc: [MEAD] });
    expect(held(sim, woman)).toEqual({ armor: null, misc: [] });
    expect(held(sim, dying)).toEqual({ armor: null, misc: [] });
    expect(held(sim, outsider)).toEqual({ armor: null, misc: [] });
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
