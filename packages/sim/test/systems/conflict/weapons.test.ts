import { type ContentSet, parseContentSet, type WeaponType } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Equipment, Settler } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { type Command, halfCellMapFromCells, Simulation } from '../../../src/index.js';
import {
  armedWith,
  damageVsTarget,
  SHIP_SIEGE_DAMAGE_FACTOR,
} from '../../../src/systems/conflict/weapons.js';
import { isRangedWeapon, isSiegeWeapon } from '../../../src/systems/index.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';

const SWORDSMAN = 6;
const FIGHTER = 31;
const BOW_MUNITION = 1;
const STONE_MUNITION = 2;
const AREA_DAMAGE = 2;

/** The `weapons.ini` shapes: melee rows carry no munition, a bow fires munition without an area damage type,
 *  and a catapult carries both. Rows of one job are split by another so the grouping keeps source order. */
function weaponContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: SWORDSMAN, id: 'swordsman' },
        { typeId: FIGHTER, id: 'fighter' },
      ],
      buildings: [{ typeId: 1, id: 'headquarters', kind: 'storage' }],
      weapons: [
        { typeId: 5, id: 'sword_short', tribeType: 1, mainType: 3, jobType: SWORDSMAN },
        { typeId: 1, id: 'fist', tribeType: 1, mainType: 1, jobType: FIGHTER },
        { typeId: 8, id: 'mace', tribeType: 2, mainType: 4, jobType: SWORDSMAN },
        {
          typeId: 7,
          id: 'catapult',
          tribeType: 1,
          mainType: 7,
          munitionType: STONE_MUNITION,
          damageType: AREA_DAMAGE,
        },
        { typeId: 6, id: 'bow_short', tribeType: 1, mainType: 6, munitionType: BOW_MUNITION },
      ],
    }),
  );
}

function weapon(content: ContentSet, id: string): WeaponType {
  const found = content.weapons.find((w) => w.id === id);
  if (found === undefined) throw new Error(`fixture has no weapon "${id}"`);
  return found;
}

describe('weapon classes', () => {
  it('a munition makes a weapon ranged, and only an area damage type makes it a siege weapon', () => {
    const content = weaponContent();
    const classes = ['fist', 'sword_short', 'bow_short', 'catapult'].map((id) => {
      const w = weapon(content, id);
      return [id, isRangedWeapon(w), isSiegeWeapon(w)];
    });
    expect(classes).toEqual([
      ['fist', false, false],
      ['sword_short', false, false],
      ['bow_short', true, false],
      ['catapult', true, true],
    ]);
  });
});

describe('a siege stone on a ship', () => {
  const HANDCART = 1;
  const SHIP_SMALL = 3;
  const VIKING = 1;
  const P1 = 1;
  const MAP_SIDE = 8;
  const STONE = 350;

  it('deals the ship its column times the ship factor, every other blow and vehicle the column itself', () => {
    const s = new Simulation({
      seed: 1,
      content: testContent(),
      map: halfCellMapFromCells({
        width: MAP_SIDE,
        height: MAP_SIDE,
        typeIds: new Array(MAP_SIDE * MAP_SIDE).fill(0),
      }),
    });
    const ctx = ctxOf(s);
    const spawn = (vehicleType: number, x: number) => {
      const e = createVehicle(s.world, ctx, { vehicleType, x, y: 4, tribe: VIKING, owner: P1 });
      if (e === null) throw new Error(`vehicle type ${vehicleType} missing`);
      return e;
    };
    const ship = spawn(SHIP_SMALL, 4);
    const cart = spawn(HANDCART, 10);
    expect(damageVsTarget(s.world, ctx, ship, STONE, true)).toBe(STONE * SHIP_SIEGE_DAMAGE_FACTOR);
    expect(damageVsTarget(s.world, ctx, ship, STONE, false)).toBe(STONE);
    expect(damageVsTarget(s.world, ctx, cart, STONE, true)).toBe(STONE);
  });
});

describe('the weapon a person fights with', () => {
  const VIKING = 1;
  const SOLDIER = 31;
  const SPEARMAN = 33;
  const HERO = 42;
  const SIEGFRIED_JOB = 43;
  const SIEGFRIED = 2;
  /** A good the spearman's row and Siegfried's share, as the real iron spear is. */
  const SPEAR_GOOD = 19;
  const MAP_SIDE = 8;

  /** The fixture with a spearman class and a hero whose rows both name the spear good. */
  function sharedGoodContent(): ContentSet {
    const base = testContent();
    return parseContentSet(
      withLooks({
        ...base,
        goods: [...base.goods, { typeId: SPEAR_GOOD, id: 'spear_iron', equip: { category: 'weapon' } }],
        jobs: [
          ...base.jobs,
          { typeId: SPEARMAN, id: 'soldier_spear_iron', plays: { profession: SOLDIER, armed: true } },
          { typeId: SIEGFRIED_JOB, id: 'hero_spear_siegfried', plays: { profession: HERO, hero: SIEGFRIED } },
        ],
        heroes: [...base.heroes, { typeId: SIEGFRIED, id: 'siegfried', playedJob: SIEGFRIED_JOB }],
        weapons: [
          ...base.weapons,
          { typeId: 1, id: 'fist', tribeType: VIKING, jobType: SOLDIER },
          { typeId: 5, id: 'iron_spear', tribeType: VIKING, jobType: SPEARMAN, goodType: SPEAR_GOOD },
          { typeId: 6, id: 'hero_spear', tribeType: VIKING, jobType: SIEGFRIED_JOB, goodType: SPEAR_GOOD },
        ],
      }),
    );
  }

  it('is the row of the good he holds that binds the job he is played as, else his own', () => {
    const sim = new Simulation({
      seed: 1,
      content: sharedGoodContent(),
      map: halfCellMapFromCells({
        width: MAP_SIDE,
        height: MAP_SIDE,
        typeIds: new Array(MAP_SIDE * MAP_SIDE).fill(0),
      }),
    });
    const spawn = (fields: Partial<Extract<Command, { kind: 'spawnSettler' }>>): Entity => {
      const before = new Set(sim.world.query(Settler));
      sim.enqueueSetup({ kind: 'spawnSettler', x: 2, y: 2, tribe: VIKING, ...fields });
      sim.step();
      const made = [...sim.world.query(Settler)].find((e) => !before.has(e));
      if (made === undefined) throw new Error('setup: the spawn was refused');
      return made;
    };
    const fights = (e: Entity) => armedWith(sim.world, ctxOf(sim), e)?.weapon.id;
    const spearman = spawn({ jobType: SOLDIER, equipment: { weapon: { goodType: SPEAR_GOOD } } });
    const bare = spawn({ jobType: SOLDIER });
    const siegfried = spawn({ jobType: HERO, hero: SIEGFRIED });
    expect(fights(spearman)).toBe('iron_spear');
    expect(fights(bare)).toBe('fist');
    expect(sim.world.get(siegfried, Equipment).weapon?.goodType).toBe(SPEAR_GOOD);
    expect(fights(siegfried)).toBe('hero_spear');
  });
});
