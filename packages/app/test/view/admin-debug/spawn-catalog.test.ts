import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { GOOD_SWORD_SHORT } from '@open-northland/content/catalog/ids/index';
import { JOB_HERO, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { PLACED_HITPOINTS_MAX } from '@open-northland/data';
import { parseCommandEnvelope } from '@open-northland/sim';
import { PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import {
  type ArmorEntry,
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

  it('holds a pool past the bound an imported spawn passes to it, so the replay reads back', () => {
    const cmd = personSpawnCommand(presetOf('man'), { ...person, hitpoints: 2 * PLACED_HITPOINTS_MAX });
    expect(cmd).toMatchObject({ hitpoints: PLACED_HITPOINTS_MAX });
    const logged = JSON.parse(JSON.stringify({ v: 2, origin: 'admin', command: cmd }));
    expect(parseCommandEnvelope(logged)).toEqual(logged);
  });
});
