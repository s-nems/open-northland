import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { MONSTER_TRIBE_WERESNAKE, MONSTER_TRIBE_WEREWOLF } from '@open-northland/content/catalog/creatures';
import {
  JOB_ARCHER,
  JOB_ARCHER_LONG,
  JOB_SOLDIER_SPEAR,
  JOB_SOLDIER_SPEAR_WOODEN,
} from '@open-northland/content/catalog/jobs';
import { INDEXED_CHARACTER_PALETTE } from '@open-northland/content/catalog/roster';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { isAnimalBody } from '@open-northland/content/settler-gfx/index';
import {
  type ResolvedLook,
  resolveAnimalJobLooks,
  resolveLooks,
} from '@open-northland/content/sprite-sheet/character-looks';
import { HumanPalettes } from '@open-northland/data';
import type { SettlerCharacter } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import {
  characterTablesUnderTest,
  contentDir,
  hasRealIr,
  rawIrUnderTest,
  servedAtlasManifest,
} from '../helpers.js';

/**
 * Pins which atlas each character layer loads from against the served content: a look draws through the
 * human palette LUT or in its baked skin as a whole, since a baked head drawn through the paletted shader
 * reads its colours as palette indices.
 */

const VIKING = 1;
const FRANK = 2;
const EGYPT = 7;
/** The viking soldier body, drawn in the armor recipe's own bands by every tribe that borrows it. */
const VIKING_SOLDIER_BODY = 'cr_hum_body_05';
/** A byzantine record's grizzly body, a creature without armor. */
const GRIZZLY_BODY = 'cr_hum_body_72';
const INDEXED_SUFFIX = `.${INDEXED_CHARACTER_PALETTE}`;

/** The tribes the pack draws in their own skins (`ownSkinFlag`). */
function ownSkinTribes(ir: ContentIr): ReadonlySet<number> {
  return new Set(
    (ir.tribes ?? []).flatMap(({ typeId, ownSkin }) =>
      ownSkin === true && typeId !== undefined ? [typeId] : [],
    ),
  );
}

function atlasServed(stem: string): boolean {
  return servedAtlasManifest(stem) !== undefined;
}

/** Every look of every civilization that authors `[jobbasegraphics]` records, as the LUT-loaded sheet
 *  resolves it. */
function everyLook(ir: ContentIr): ResolvedLook[] {
  const own = ownSkinTribes(ir);
  const tribes = [...new Set((ir.jobGraphics ?? []).map((row) => row.tribe))].filter(
    (tribe) => !own.has(tribe),
  );
  return [
    ...[...resolveLooks(ir, tribes, INDEXED_CHARACTER_PALETTE).values()].flatMap((bySpec) =>
      [...bySpec.values()].flat(),
    ),
    ...[...resolveAnimalJobLooks(ir, tribes).values()].flatMap((byJob) => [...byJob.values()].flat()),
  ];
}

describe.runIf(hasRealIr() && existsSync(resolve(contentDir(), 'bobs')))('character look palettes', () => {
  it('loads each look indexed or baked as one, the heads following the body', () => {
    const looks = everyLook(rawIrUnderTest() as ContentIr);
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      for (const stem of [look.bodyStem, ...look.headStems]) {
        expect(stem.endsWith(INDEXED_SUFFIX), `${look.bodyStem} layer ${stem}`).toBe(look.indexed);
      }
    }
  });

  it('keeps baked exactly the bodies the pipeline serves no recolourable atlas for', () => {
    for (const look of everyLook(rawIrUnderTest() as ContentIr)) {
      const indexedServed = atlasServed(`${look.bodyBmd}${INDEXED_SUFFIX}`);
      if (isAnimalBody(look.bodyBmd)) {
        expect(indexedServed, `${look.bodyBmd} unexpectedly has an indexed atlas`).toBe(false);
        expect(atlasServed(look.bodyStem), `${look.bodyStem} is not served`).toBe(true);
      } else if (atlasServed(`${look.bodyBmd}.${look.bodyPalette}`)) {
        expect(indexedServed, `${look.bodyBmd} is served baked but not indexed`).toBe(true);
      }
    }
  });

  it('keeps every look of a tribe the pack draws in its own skin, the weresnake and the werewolf, authored', () => {
    const ir = rawIrUnderTest() as ContentIr;
    expect([...ownSkinTribes(ir)].sort((a, b) => a - b)).toEqual([
      MONSTER_TRIBE_WERESNAKE,
      MONSTER_TRIBE_WEREWOLF,
    ]);
    const looks = [...resolveLooks(ir, [...ownSkinTribes(ir)], INDEXED_CHARACTER_PALETTE).values()].flatMap(
      (bySpec) => [...bySpec.values()].flat(),
    );
    expect(looks.length).toBeGreaterThan(0);
    for (const look of looks) {
      expect(look.indexed, look.bodyStem).toBe(false);
      for (const stem of [look.bodyStem, ...look.headStems]) {
        expect(stem.endsWith(INDEXED_SUFFIX), `${look.bodyStem} layer ${stem}`).toBe(false);
      }
    }
  });

  it('draws the frank and egyptian soldiers through the LUT, whatever skin their records name', () => {
    const tables = characterTablesUnderTest([VIKING, FRANK, EGYPT]);
    expect(tables).not.toBeNull();
    const soldiers: [number, number][] = [
      [FRANK, JOB_SOLDIER_SPEAR_WOODEN],
      [FRANK, JOB_SOLDIER_SPEAR],
      [EGYPT, JOB_SOLDIER_SPEAR_WOODEN],
      [EGYPT, JOB_ARCHER],
      [EGYPT, JOB_ARCHER_LONG],
    ];
    for (const [tribe, job] of soldiers) {
      const character: SettlerCharacter | undefined = tables?.get(tribe)?.byJob[job];
      expect(character, `tribe ${tribe} job ${job}`).toBeDefined();
      expect(character?.indexed, `tribe ${tribe} job ${job}`).not.toBe(false);
    }
  });

  it('gives every other civilization soldier an armor layout of ramps the lane carries', () => {
    const ir = rawIrUnderTest() as ContentIr;
    const ramps = new Set(Object.keys(HumanPalettes.parse(ir.humanPalettes).ramps));
    const soldierJobs = new Set(
      (ir.jobs ?? []).filter((job) => job.id?.startsWith('soldier') === true).map((job) => job.typeId),
    );
    const soldiers = everyLook(ir).filter(
      (look) =>
        look.indexed &&
        soldierJobs.has(look.job) &&
        look.bodyBmd !== VIKING_SOLDIER_BODY &&
        look.bodyBmd !== GRIZZLY_BODY,
    );
    expect(soldiers.length).toBeGreaterThan(0);
    for (const look of soldiers) {
      const armor = look.palette.armor;
      expect(armor, look.bodyBmd).toBeDefined();
      for (const { tiers } of armor?.bands ?? []) {
        for (const tier of tiers) if (tier !== undefined) expect(ramps, look.bodyBmd).toContain(tier.ramp);
      }
    }
  });

  it("leaves each carried-load band to the load: no recipe a woman's look rolls or a good lays touches it", () => {
    const ir = rawIrUnderTest() as ContentIr;
    const palettes = HumanPalettes.parse(ir.humanPalettes);
    const recipes = new Map(palettes.recipes.map((recipe) => [recipe.name, recipe]));
    const loaded = everyLook(ir).filter((look) => look.palette.load !== undefined);
    expect(loaded.length).toBeGreaterThan(0);
    for (const look of loaded) {
      const band = look.palette.load?.band;
      const names = [
        ...look.palette.random,
        ...palettes.players.map((player) => player.female),
        ...palettes.jobChanges.flatMap((change) =>
          change.job === look.job && change.recipe !== undefined ? [change.recipe] : [],
        ),
        ...palettes.goodRecipes.map((good) => good.recipe),
      ];
      for (const name of names) {
        for (const patch of recipes.get(name)?.patches ?? []) {
          const reads = patch.source.kind === 'copy' ? patch.source.band : undefined;
          expect([patch.band, reads], `${look.bodyBmd} recipe ${name}`).not.toContain(band);
        }
      }
    }
  });
});
