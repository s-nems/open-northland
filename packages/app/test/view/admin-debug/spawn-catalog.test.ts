import { type JobRequirement, PLACED_HITPOINTS_MAX } from '@open-northland/data';
import { parseCommandEnvelope, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { grassTerrain } from '../../../src/catalog/buildings.js';
import { WOOD_YIELD_PER_NODE } from '../../../src/catalog/felling.js';
import { JOB_CIVILIST, JOB_COLLECTOR, JOB_HERO, JOB_SOLDIER } from '../../../src/catalog/jobs.js';
import { MINE_LEVELS, STONE_DEPOSIT_UNITS } from '../../../src/catalog/mining.js';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '../../../src/game/rules.js';
import {
  GOOD_BOW_LONG,
  GOOD_BOW_SHORT,
  GOOD_SPEAR_IRON,
  GOOD_SPEAR_WOODEN,
  GOOD_STONE,
  GOOD_SWORD_LONG,
  GOOD_SWORD_SHORT,
  GOOD_WOOD,
  WEAPON_FISTS,
  WEAPON_SWORD,
} from '../../../src/game/sandbox/ids/index.js';
import { ARMED, heldWeapon, sandboxContent, spawnFieldsOf } from '../../../src/game/sandbox/index.js';
import { resourceCommand } from '../../../src/game/sandbox/place/index.js';
import { createSceneSim } from '../../../src/scenes/index.js';
import { sandboxScene } from '../../../src/scenes/sandbox/index.js';
import {
  type ArmorEntry,
  everyJobExperience,
  HERO_PRESETS,
  heroSpawnCommand,
  PERSON_PRESETS,
  type PersonPreset,
  personSpawnCommand,
  SOLDIER_WEAPONS,
  type SoldierWeapon,
  soldierSpawnCommand,
} from '../../../src/view/admin-debug/spawn-catalog.js';

/**
 * The admin/debug spawn palette's pure command mapping: a soldier carries its weapon and armor, a person
 * neither, a non-positive health is left to the sim, and a resource resolves to the right node lifecycle.
 */

/** Bjarni's number in the heroes lane. */
const BJARNI = 3;

describe('admin spawn command mapping', () => {
  // The running content's goods table the palette resolves weapon-good slugs against.
  const sandboxGoods = sandboxContent(grassTerrain(4, 4)).goods;
  const person = { player: 1, tribe: PRIMARY_TRIBE, hitpoints: 0, x: 2, y: 3 };
  const weapon = (good: string | undefined): SoldierWeapon => {
    const found = SOLDIER_WEAPONS.find((entry) => entry.good === good);
    if (found === undefined) throw new Error(`missing weapon for good ${good}`);
    return found;
  };
  const presetOf = (id: PersonPreset['id']): PersonPreset => {
    const found = PERSON_PRESETS.find((entry) => entry.id === id);
    if (found === undefined) throw new Error(`missing preset ${id}`);
    return found;
  };

  it('offers a man, a woman and both children, the woman and the girl spawning female', () => {
    expect(PERSON_PRESETS.map(({ id, jobType, stage }) => [id, jobType, stage])).toEqual([
      ['man', JOB_CIVILIST, undefined],
      ['woman', JOB_CIVILIST, undefined],
      ['boy', JOB_CIVILIST, 'child'],
      ['girl', JOB_CIVILIST, 'child'],
    ]);
    const sim = createSceneSim(sandboxScene);
    const before = new Set(sim.snapshot().entities.map((e) => e.id));
    for (const id of ['man', 'woman', 'boy', 'girl'] as const)
      sim.enqueueSetup(personSpawnCommand(presetOf(id), { ...person, player: HUMAN_PLAYER }));
    sim.step();
    const spawned = sim
      .snapshot()
      .entities.filter((e) => !before.has(e.id) && e.components.Settler !== undefined)
      .sort((a, b) => a.id - b.id);
    expect(spawned.map((e) => e.components.Female !== undefined)).toEqual([false, true, false, true]);
    expect(spawned.map((e) => (e.components.Settler as { jobType: number }).jobType)).toEqual([
      JOB_CIVILIST,
      JOB_CIVILIST,
      JOB_CIVILIST,
      JOB_CIVILIST,
    ]);
    expect(spawned.map((e) => (e.components.Age as { stage?: string } | undefined)?.stage)).toEqual([
      undefined,
      undefined,
      'child',
      'child',
    ]);
  });

  it('a soldier wields its weapon and wears its armor, both also in its equipment slots', () => {
    const chain: ArmorEntry = { armorClass: 3, good: 999, id: 'armor_chain' };
    const cmd = soldierSpawnCommand({
      ...person,
      hitpoints: 250,
      weapon: weapon('sword_short'),
      armor: chain,
      x: 7,
      y: 9,
      goods: sandboxGoods,
    });
    expect(cmd).toEqual({
      kind: 'spawnSettler',
      jobType: JOB_SOLDIER,
      x: 7,
      y: 9,
      tribe: PRIMARY_TRIBE,
      owner: 1,
      hitpoints: 250,
      weaponTypeId: WEAPON_SWORD,
      armorClass: 3,
      // The goods in the slots drive the drawn look and the settler panel's equipment rows.
      equipment: { weapon: { goodType: GOOD_SWORD_SHORT }, armor: { goodType: 999 } },
    });
  });

  it('a hero stands in its own tribe as the hero profession with his hero, whoever owns it', () => {
    const bjarni = HERO_PRESETS.find((preset) => preset.id === 'hero_sword_bjarni');
    if (bjarni === undefined) throw new Error('no Bjarni preset');
    expect(heroSpawnCommand(bjarni, { player: 3, hitpoints: 0, x: 4, y: 6 })).toEqual({
      kind: 'spawnSettler',
      jobType: JOB_HERO,
      hero: BJARNI,
      x: 4,
      y: 6,
      tribe: bjarni.tribe,
      owner: 3,
    });
  });

  it('a bare-handed, unarmored soldier spawns as the soldier with fists and empty slots', () => {
    const cmd = soldierSpawnCommand({
      ...person,
      weapon: weapon(undefined),
      armor: null,
      goods: sandboxGoods,
    });
    expect(cmd).toEqual({
      kind: 'spawnSettler',
      jobType: JOB_SOLDIER,
      x: 2,
      y: 3,
      tribe: PRIMARY_TRIBE,
      owner: 1,
      weaponTypeId: WEAPON_FISTS,
    });
  });

  it('a person carries nothing, and the seat tribe and non-positive health pass as the sim defaults', () => {
    const FRANK = 2;
    const cmd = personSpawnCommand(presetOf('man'), { ...person, tribe: FRANK });
    expect(cmd).toEqual({ kind: 'spawnSettler', jobType: JOB_CIVILIST, x: 2, y: 3, tribe: FRANK, owner: 1 });
    expect(personSpawnCommand(presetOf('man'), { ...person, experience: [[7, 50]] })).toMatchObject({
      experience: [[7, 50]],
    });
  });

  it('holds a pool past the bound an imported spawn passes to it, so the replay reads back', () => {
    const cmd = personSpawnCommand(presetOf('man'), { ...person, hitpoints: 2 * PLACED_HITPOINTS_MAX });
    expect(cmd).toMatchObject({ hitpoints: PLACED_HITPOINTS_MAX });
    const logged = JSON.parse(JSON.stringify({ v: 2, origin: 'admin', command: cmd }));
    expect(parseCommandEnvelope(logged)).toEqual(logged);
  });

  it('every job experience clears each need and training row of the content', () => {
    const content = sandboxContent(grassTerrain(4, 4));
    const [track] = content.jobExperience;
    const [tribe] = content.tribes;
    if (track === undefined || tribe === undefined) throw new Error('sandbox lacks a track or a tribe');
    const RAW_TRACK = 77;
    const rows: JobRequirement[] = [
      { requirement: 'need', target: 'job', targetId: 19, amount: 10, experienceTypes: [track.typeId] },
      { requirement: 'need', target: 'job', targetId: 20, amount: 30, experienceTypes: [track.typeId] },
      { requirement: 'train', target: 'job', targetId: 19, amount: 5, experienceTypes: [RAW_TRACK] },
    ];
    const OLD_SWORD_BUCKET = 73;
    const swordRow: JobRequirement = {
      requirement: 'need',
      target: 'job',
      targetId: JOB_SOLDIER,
      amount: 10,
      experienceTypes: [OLD_SWORD_BUCKET],
    };
    const withRows = { ...content, tribes: [{ ...tribe, jobRequirements: [...rows, swordRow] }] };
    const xp = new Map(everyJobExperience(withRows));
    for (const row of rows) {
      expect(
        systems.requirementRepeats(content.jobExperience, xp, row.experienceTypes),
      ).toBeGreaterThanOrEqual(row.amount);
    }
    // The fighter's row names an old bucket nothing reads; the personal counter starts full instead.
    expect(xp.has(OLD_SWORD_BUCKET)).toBe(false);
    expect(xp.get(systems.FIGHT_EXPERIENCE_TYPE.PERSONAL)).toBe(systems.FIGHT_EXPERIENCE_FULL_UNITS);
  });

  it('a wood resource resolves to a felled tree node', () => {
    const cmd = resourceCommand(GOOD_WOOD, 4, 5);
    expect(cmd).toEqual({
      kind: 'placeResource',
      good: GOOD_WOOD,
      x: 4,
      y: 5,
      remaining: WOOD_YIELD_PER_NODE,
      harvestAtomic: expect.any(Number),
      felling: true,
    });
  });

  it('a stone resource resolves to a mined deposit node', () => {
    const cmd = resourceCommand(GOOD_STONE, 1, 1);
    expect(cmd?.kind).toBe('placeResource');
    if (cmd?.kind !== 'placeResource') throw new Error('expected placeResource');
    expect(cmd.remaining).toBe(STONE_DEPOSIT_UNITS);
    expect(cmd.deposit).toEqual({ levels: MINE_LEVELS });
    expect(cmd.felling).toBeUndefined();
  });

  it('an unknown good is not spawnable (null command)', () => {
    expect(resourceCommand(9999, 0, 0)).toBeNull();
  });
});

describe('a sandbox person - the soldier by the weapon good he holds', () => {
  const content = sandboxContent(grassTerrain(4, 4));

  it('makes each armed soldier the soldier profession holding his weapon good', () => {
    expect(spawnFieldsOf(content, ARMED.woodenSpear)).toEqual({
      jobType: JOB_SOLDIER,
      equipment: { weapon: { goodType: GOOD_SPEAR_WOODEN } },
    });
    expect(spawnFieldsOf(content, ARMED.ironSpear).equipment).toEqual({
      weapon: { goodType: GOOD_SPEAR_IRON },
    });
    expect(spawnFieldsOf(content, ARMED.shortSword).equipment).toEqual({
      weapon: { goodType: GOOD_SWORD_SHORT },
    });
    expect(spawnFieldsOf(content, ARMED.longSword).equipment).toEqual({
      weapon: { goodType: GOOD_SWORD_LONG },
    });
    expect(spawnFieldsOf(content, ARMED.shortBow).equipment).toEqual({
      weapon: { goodType: GOOD_BOW_SHORT },
    });
    expect(spawnFieldsOf(content, ARMED.longBow).equipment).toEqual({ weapon: { goodType: GOOD_BOW_LONG } });
  });

  it('resolves the good against the running content - real goodtypes.ini ids, not the sandbox +100', () => {
    // On a decoded map the sim plays on the merged real content whose weapon goods keep the
    // goodtypes.ini ids (37–42); the slug join must land there, or the panel's Weapon row shows an
    // unknown good (the empty-socket bug this pins).
    const realGoods = [
      { typeId: 38, id: 'bow_long' },
      { typeId: 42, id: 'sword_long' },
    ];
    expect(heldWeapon(realGoods, 'sword_long')).toEqual({ weapon: { goodType: 42 } });
    expect(heldWeapon(realGoods, 'bow_long')).toEqual({ weapon: { goodType: 38 } });
    // A content without the slug (a minimal fixture) spawns the soldier without an equipment weapon.
    expect(heldWeapon(realGoods, 'sword_short')).toBeUndefined();
  });

  it('the bare-handed warrior and a civilian get no equipment weapon (empty slot → their own body)', () => {
    expect(spawnFieldsOf(content, JOB_SOLDIER).equipment).toBeUndefined();
    expect(spawnFieldsOf(content, JOB_COLLECTOR).equipment).toBeUndefined();
    expect(spawnFieldsOf(content, JOB_CIVILIST).equipment).toBeUndefined();
  });

  it('refuses a job a person is only played as', () => {
    const armedClass = content.jobs.find((job) => job.plays?.armed === true);
    if (armedClass === undefined) throw new Error('the sandbox plays no armed class');
    expect(() => spawnFieldsOf(content, armedClass.typeId)).toThrow();
  });
});
