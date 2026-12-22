import { mkdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildStringCif, sampleMapLines } from '../../../../../packages/formats/test/fixtures/cif.js';
import { rampPalette } from '../../../../../packages/formats/test/fixtures/palette.js';
import { encodePcx } from '../../../../../packages/formats/test/fixtures/pcx.js';
import { collectReport } from '../../../src/report.js';
import { buildIr, resolveIniSources } from '../../../src/stages/ir/index.js';
import { makeTempDir } from '../../support/game-tree.js';

/** Where the pack keeps the vertex colour table. */
const VERTEX_PALETTE_DIR = 'Data/engine2d/bin/palettes/misc';

describe('buildIr / resolveIniSources', () => {
  let game: string;

  beforeEach(async () => {
    const root = (await makeTempDir('ir')).path;
    game = join(root, 'game');
    await mkdir(join(game, 'Data', 'logic'), { recursive: true });
    await mkdir(join(game, 'rules/tribes'), { recursive: true });
    await mkdir(join(game, 'rules/atomic-animations'), { recursive: true });
    await mkdir(join(game, 'rules/types'), { recursive: true });
    await writeFile(
      join(game, 'Data', 'logic', 'goodtypes.ini'),
      '[goodtype]\nname "wood"\ntype 7\natomicForHarvesting 26\n',
    );
    // The carrier's `baseatomics 1` names the [jobtype] above it, so its base-job reference resolves.
    await writeFile(
      join(game, 'Data', 'logic', 'jobtypes.ini'),
      '[jobtype]\ntype 1\nname "civilian"\nallowatomic 22\n' +
        '[jobtype]\ntype 3\nname "carrier"\nallowatomic 5\nbaseatomics 1\n',
    );
    await writeFile(
      join(game, 'Data', 'logic', 'landscapetypes.ini'),
      '[landscapetype]\ntype 2\nname "grass"\n',
    );
    await writeFile(
      join(game, 'Data', 'logic', 'vehicletypes.ini'),
      '[vehicletype]\ntype 1\nname "handcart"\nlogicsize 0\nstockslots 15\npassengerslots 0\n',
    );
    // Armor's goodtype 7 is the [goodtype] above so its cross-reference resolves.
    await writeFile(
      join(game, 'Data', 'logic', 'armortypes.ini'),
      '[armortype]\nname "leather armor"\ntype 2\nmainType 1\ngoodtype 7\nmaterialType 2\nweight 0\nblockingValue 5\n',
    );
    await writeFile(
      join(game, 'rules/tribes', 'tribetypes.ini'),
      '[tribetype]\ntype 1\nname "viking"\nallowjob 1\nallowjob 3\nsetatomic 3 5 "viking_carry"\n',
    );
    await writeFile(
      join(game, 'rules/atomic-animations', 'atomicanimations.ini'),
      '[atomicanimation]\nname "viking_carry"\nlength 40\ninterruptable 1\n',
    );
    // Weapon wields jobType 3 (the [jobtype] above) so its cross-reference resolves.
    await writeFile(
      join(game, 'rules/types', 'weapons.ini'),
      '[weapontype]\ntribetype 1\ntype 2\nname "fist"\nminimumrange 1\nmaximumrange 1\ndamagevalue 0 400\njobtype 3\n',
    );
    // The pack's required building sets file; this tree has no houses to group.
    await mkdir(join(game, 'rules/buildings'), { recursive: true });
    await writeFile(
      join(game, 'rules/buildings', 'building-sets.json'),
      JSON.stringify({ version: 1, sets: [], tribes: [] }),
    );
    // The pack's required vertex colour table.
    await mkdir(join(game, VERTEX_PALETTE_DIR), { recursive: true });
    await writeFile(
      join(game, VERTEX_PALETTE_DIR, 'vertexcolors.pcx'),
      encodePcx({ width: 1, height: 1, pixels: Uint8Array.of(0), palette: rampPalette() }),
    );
    await mkdir(join(game, 'maps/community', 'tutorial_002'), { recursive: true });
    await writeFile(
      join(game, 'maps/community', 'tutorial_002', 'map.cif'),
      buildStringCif(sampleMapLines()),
    );
  });

  afterEach(async () => {
    await rm(join(game, '..'), { recursive: true, force: true });
  });

  it('reads the readable .ini sources and assembles a validated ContentSet', async () => {
    const set = await buildIr({ data: game });

    expect(set.manifest.generatedFrom).toEqual({ data: basename(game) });
    expect(set.goods.map((g) => g.id)).toEqual(['wood']);
    expect(set.goods[0]?.atomics.harvest).toBe(26);
    expect(set.jobs.map((j) => j.id)).toEqual(['civilian', 'carrier']);
    expect(set.jobs[1]).toMatchObject({ allowedAtomics: [5], baseJob: 1 });
    expect(set.weapons.map((w) => w.id)).toEqual(['fist']);
    expect(set.weapons[0]).toMatchObject({ typeId: 2, tribeType: 1, jobType: 3, damage: { '0': 400 } });
    expect(set.weapons[0]?.source?.layer).toBe('mod');
    expect(set.landscape.map((l) => l.id)).toEqual(['grass']);
    expect(set.vehicles.map((v) => v.id)).toEqual(['handcart']);
    expect(set.vehicles[0]).toMatchObject({ typeId: 1, stockSlots: 15, passengerSlots: 0, logicSize: 0 });
    expect(set.vehicles[0]?.source?.layer).toBe('base');
    expect(set.vertexPalette).toHaveLength(VERTEX_PALETTE_ENTRIES);
    expect(set.armor.map((a) => a.id)).toEqual(['leather_armor']);
    expect(set.armor[0]).toMatchObject({ typeId: 2, goodType: 7, materialType: 2, blockingValue: 5 });
    expect(set.armor[0]?.source?.layer).toBe('base');
    expect(set.tribes.map((t) => t.id)).toEqual(['viking']);
    expect(set.atomicAnimations.map((a) => a.name)).toEqual(['viking_carry']);
    // The map.cif logic header is decoded into the IR alongside the .ini type tables.
    expect(set.maps.map((m) => m.id)).toEqual(['tutorial_002']);
    expect(set.maps[0]).toMatchObject({ width: 142, height: 146, mapType: 1 });
    // Provenance stamps the mod layer on a rules source, base on a Data/logic one.
    expect(set.goods[0]?.source?.layer).toBe('base');
    expect(set.tribes[0]?.source?.layer).toBe('mod');
  });

  it('cross-validates: a tribe binding to an absent jobType fails parseContentSet', async () => {
    // Point the tribe's setatomic at jobType 99, which no [jobtype] defines.
    await writeFile(
      join(game, 'rules/tribes', 'tribetypes.ini'),
      '[tribetype]\ntype 1\nname "viking"\nsetatomic 99 5 "viking_carry"\n',
    );
    await expect(buildIr({ data: game })).rejects.toThrow(/unknown jobType 99/);
  });

  it('drops and reports a missing source instead of aborting', async () => {
    // The rule paths are always requested and resolve against the data root this fixture lays down.
    const noOverlay = await resolveIniSources({ data: game });
    // Sort both sides: sources resolve in wanted-list order, not path order.
    expect(noOverlay.map((s) => s.file).sort()).toEqual(
      [
        'Data/logic/armortypes.ini',
        'Data/logic/goodtypes.ini',
        'Data/logic/jobtypes.ini',
        'Data/logic/landscapetypes.ini',
        'Data/logic/vehicletypes.ini',
        'rules/atomic-animations/atomicanimations.ini',
        'rules/tribes/tribetypes.ini',
        'rules/types/weapons.ini',
      ].sort(),
    );

    // Remove a base file: it's resolved-away and reported, not a throw. (Drop the armor source
    // too: it references good 7, which the cross-ref would flag as dangling once goods is empty -
    // unrelated to this missing-source resilience check.)
    await rm(join(game, 'Data', 'logic', 'goodtypes.ini'));
    await rm(join(game, 'Data', 'logic', 'armortypes.ini'));
    const { result: partial, report } = await collectReport(() => resolveIniSources({ data: game }));
    expect(partial.some((s) => s.file.endsWith('goodtypes.ini'))).toBe(false);
    expect(report.missing).toContainEqual({
      stage: 'ir',
      subject: 'Data/logic/goodtypes.ini',
      reason: 'ini source not found',
    });

    const set = await buildIr({ data: game });
    expect(set.goods).toEqual([]); // missing goods source -> empty, rest still present
    expect(set.jobs.length).toBe(2);
  });
});
