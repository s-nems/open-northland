import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type GroundTable,
  groundLatticeOf,
  isRefusalReason,
  type MapContentNames,
} from '@open-northland/data/map-format';
import {
  createProblemChecker,
  type Finding,
  gameStageFindings,
  groundFindings,
  mapChecks,
  mapGround,
} from '@open-northland/editor/check';
import { copyAsEditorMap, saveMap } from '@open-northland/editor/io';
import { decodedTerrainOf, type MapModel, openMapModel } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf, mapGroundTable } from '../../../src/content/map/loader.js';
import { savedCheck } from '../../../src/content/map-source/installed.js';
import { loadMapDocuments } from '../../../src/entries/editor/save/documents.js';
import { loweringRowsOf } from '../../../src/entries/editor/save/lowering-rows.js';
import { playerChoices } from '../../../src/entries/editor/stages/players/choices.js';
import { hasRealIr, loadContentUnderTest, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * The editor's check over every content map. A map the game ships has no row that blocks play. The
 * copy the editor opens of it blocks play exactly where the game refuses that copy once saved, its
 * documents read through every stage of the loader. `ON_CHECK_COUNTS=<file>` writes how many maps
 * and findings each check gives.
 */

/** Reading and checking every map twice and saving each copy; a hang guard sized for a contended
 *  machine. */
const CORPUS_TIMEOUT_MS = 900_000;
const COPY = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  made: { release: 'dev', at: '2026-11-27T10:00:00Z' },
  pack: 'ab'.repeat(32),
};
const SAVED = { release: 'dev', at: '2026-11-27T11:00:00Z' };
const STAMP = { pack: COPY.pack, release: SAVED.release, build: 'test' };
/** A test design value: a check that fires on more than this share of the shipped maps says nothing
 *  an author of one map needs, and wants a better rule. */
const NOISE_SHARE = 0.5;

/** What the check finds on one map and on the copy the editor opens of it. */
interface Checked {
  readonly id: string;
  readonly original: readonly Finding[];
  /** The refusal reasons the copy's rows give, with how many of each stage. */
  readonly copyRefusals: readonly string[];
  /** What the game refuses the saved copy for, each stage with how many reasons it has. */
  readonly savedRefusals: readonly string[];
}

/** A served file of the content, as the editor's library reads one. */
async function servedFile(path: string): Promise<Response> {
  const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
}

/** What the editor's checks read of the content. */
interface Content {
  readonly names: MapContentNames;
  readonly ground: GroundTable;
  readonly isHeadquarters: HeadquartersTest;
}

/** Every finding the editor gives `model`: the game's stages, the checks of the ground and the
 *  editor's own checks. */
function findingsOf(model: MapModel, { names, ground, isHeadquarters }: Content): Finding[] {
  const game = gameStageFindings(model, names, ({ terrain }) => decodedTerrainOf(terrain));
  const { width, height, names: terrainNames, lanes } = model.main.terrain;
  const groundLanes = { patterns: terrainNames.patterns, a: lanes.groundA, b: lanes.groundB };
  const lattice = groundLatticeOf(width, height, groundLanes, ground);
  const own = createProblemChecker(mapChecks(model, { isHeadquarters })).refresh(model);
  const onGround = groundFindings(model, mapGround(lattice, width, height), isHeadquarters);
  return [...game.findings, ...onGround, ...own];
}

/** Per stage of the game, how many refusals: `stage n`. */
function perStage(stages: readonly { readonly stage: string; readonly count: number }[]): string[] {
  return stages.map(({ stage, count }) => `${stage} ${count}`);
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))("the editor's check of the content maps", () => {
  let maps: readonly Checked[] = [];
  beforeAll(async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const names = mapContentNamesOf(ir);
    if (names === null) throw new Error('the content has no names to check maps against');
    const { real } = await loadContentUnderTest();
    const { isHeadquarters } = playerChoices(real, {
      content: (_kind, id) => id,
      stance: (stance) => stance,
    });
    const content: Content = { names, ground: mapGroundTable(ir), isHeadquarters };
    const lowering = loweringRowsOf(ir);
    const checked: Checked[] = [];
    for (const id of mapIds().filter((stem) => !stem.includes('.'))) {
      const served = await loadMapDocuments(id, names, servedFile);
      if (served.map === null) throw new Error(`map ${id} does not open`);
      const original = openMapModel(served.map, served.assets);
      const originalFindings = findingsOf(original, content);
      const copy = openMapModel(copyAsEditorMap(served.map, COPY), served.assets);
      const blocking = findingsOf(copy, content).flatMap((finding) =>
        isRefusalReason(finding.check) ? [finding.check] : [],
      );
      const stages = new Map<string, number>();
      for (const reason of blocking) {
        const stage = reason.slice(0, reason.indexOf('.'));
        stages.set(stage, (stages.get(stage) ?? 0) + 1);
      }
      const save = saveMap(copy, [], null, {
        stamp: SAVED,
        assetFile: (asset) => served.assets.get(asset),
        content: lowering,
      });
      if (save === null) throw new Error(`the copy of ${id} saved nothing`);
      const saved = savedCheck({ copy: 'whole', ...save.saved.stored, assets: null }, names, STAMP);
      checked.push({
        id,
        original: originalFindings,
        copyRefusals: perStage([...stages].map(([stage, count]) => ({ stage, count }))),
        savedRefusals: perStage(
          saved.refused.map(({ stage, refusals, omitted }) => ({ stage, count: refusals.length + omitted })),
        ),
      });
    }
    maps = checked;
    const out = process.env.ON_CHECK_COUNTS;
    if (out !== undefined) writeFileSync(out, `${JSON.stringify(countsOf(maps), null, 1)}\n`);
  }, CORPUS_TIMEOUT_MS);

  it('lists no row that blocks play on a map the game ships', () => {
    const blocking = maps.flatMap(({ id, original }) =>
      original
        .filter((finding) => isRefusalReason(finding.check))
        .map((finding) => `${id}: ${finding.check}`),
    );
    expect([maps.length > 0, blocking]).toEqual([true, []]);
  });

  it('lists no check on more than half the shipped maps', () => {
    const { checks } = countsOf(maps);
    const noisy = Object.entries(checks).filter(([, { maps: on }]) => on > maps.length * NOISE_SHARE);
    expect(noisy).toEqual([]);
  });

  it("blocks play on the editor's copy exactly where the game refuses the saved copy", () => {
    const differ = maps.filter(
      ({ copyRefusals, savedRefusals }) => copyRefusals.join() !== savedRefusals.join(),
    );
    expect(
      differ.map(({ id, copyRefusals, savedRefusals }) => ({ id, copyRefusals, savedRefusals })),
    ).toEqual([]);
  });
});

/** Per check id, on how many maps it fires and how many findings it gives, of the shipped maps and
 *  of the copies' refusals. */
function countsOf(maps: readonly Checked[]) {
  const tally = new Map<string, { maps: number; findings: number }>();
  for (const { original } of maps) {
    const seen = new Set<string>();
    for (const { check } of original) {
      const row = tally.get(check) ?? { maps: 0, findings: 0 };
      row.findings += 1;
      if (!seen.has(check)) row.maps += 1;
      seen.add(check);
      tally.set(check, row);
    }
  }
  const copies = new Map<string, number>();
  for (const { copyRefusals } of maps)
    for (const stage of copyRefusals)
      copies.set(stage.split(' ')[0] ?? '', (copies.get(stage.split(' ')[0] ?? '') ?? 0) + 1);
  return {
    maps: maps.length,
    checks: Object.fromEntries([...tally].sort(([a], [b]) => (a < b ? -1 : 1))),
    copyRefusalStages: Object.fromEntries(copies),
    copiesRefused: maps
      .filter(({ copyRefusals }) => copyRefusals.length > 0)
      .map(({ id, copyRefusals }) => `${id}: ${copyRefusals.join(', ')}`),
  };
}
