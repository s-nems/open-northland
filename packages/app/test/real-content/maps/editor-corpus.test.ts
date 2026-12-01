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
  type HouseWaterOf,
  mapChecks,
  mapGround,
} from '@open-northland/editor/check';
import { copyAsEditorMap, type MapSave, type MapSaveDeps, saveMap } from '@open-northland/editor/io';
import { decodedTerrainOf, type MapModel, openMapModel } from '@open-northland/editor/model';
import { type LinkRules, landscapeKinds } from '@open-northland/editor/objects';
import type { HeadquartersTest, MonsterTest } from '@open-northland/editor/players';
import { groundRules } from '@open-northland/editor/terrain';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  loadMapScript,
  loadTerrainMap,
  mapContentNamesOf,
  mapGroundTable,
} from '../../../src/content/map/loader.js';
import { mapFilePath } from '../../../src/content/map-source/files.js';
import { savedCheck } from '../../../src/content/map-source/installed.js';
import { loadMapDocuments } from '../../../src/entries/editor/save/documents.js';
import { loweringRowsOf } from '../../../src/entries/editor/save/lowering-rows.js';
import { playerChoices } from '../../../src/entries/editor/stages/players/choices.js';
import {
  JOURNEY_TICKS,
  journeyDifferences,
  journeyWorld,
  makeJourneyEdits,
  modelWorld,
  PLAYED_MAPS,
  worldFacts,
} from '../editor-journey.js';
import {
  conversionViewUnderTest,
  hasRealIr,
  loadContentUnderTest,
  mapIds,
  mapsDir,
  rawIrUnderTest,
  transitionRecordsUnderTest,
} from '../helpers.js';

/**
 * Every content map as the editor opens it, read once for both parts of this file. The editor's
 * check: a map the game ships has no row that blocks play, and the copy the editor opens of it blocks
 * play exactly where the game refuses that copy once saved, its documents read through every stage of
 * the loader. `ON_CHECK_COUNTS=<file>` writes how many maps and findings each check gives. The
 * journey: the copy takes one edit per stage, is saved over its first save and opened
 * again, and holds exactly those edits; a handful of the edited copies build, from what they saved,
 * the world the editor's documents build, and play.
 */

/** Reading and checking every map twice, saving each copy twice and reading it back twice; a hang
 *  guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 900_000;
/** Building a played map's world and running it; the largest map takes the longest. */
const PLAY_TIMEOUT_MS = 300_000;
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

/** What the journey made of one map: what its documents read back differ in beyond its edits. */
interface Journeyed {
  readonly id: string;
  readonly unexpected: readonly string[];
  /** Which edits the map held something for. */
  readonly made: Readonly<Record<'placed' | 'removed' | 'start' | 'rule' | 'text' | 'subMap', boolean>>;
}

/** A copy the journey edited whose world the file plays: its files as the store holds them after the
 *  second save, and what tells apart the world the editor's documents built. */
interface Played {
  readonly files: ReadonlyMap<string, string | Uint8Array>;
  readonly facts: ReturnType<typeof worldFacts>;
}

/** A served file of the content, as the editor's library reads one. */
async function servedFile(path: string): Promise<Response> {
  const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
}

/** The files of the copy by path as its store holds them after `first` and then `second`, if any:
 *  the store keeps the files the last save names, each as that save wrote it or, kept, as before. */
function storedFiles(first: MapSave, second: MapSave | null): Map<string, string | Uint8Array> {
  const before = new Map<string, string | Uint8Array>([...first.documents, ...first.assets]);
  const last = second ?? first;
  const files = new Map<string, string | Uint8Array>();
  for (const suffix of last.suffixes) {
    const file = last.documents.get(suffix) ?? last.assets.get(suffix) ?? before.get(suffix);
    if (file !== undefined) files.set(mapFilePath(COPY.id, suffix), file);
  }
  return files;
}

/** A fetch of the copy's stored `files`. */
const storeFetch =
  (files: ReadonlyMap<string, string | Uint8Array>) =>
  async (path: string): Promise<Response> => {
    const file = files.get(path);
    if (file === undefined) return new Response(null, { status: 404 });
    return new Response(typeof file === 'string' ? file : new Uint8Array(file));
  };

/** Everything this file reads of the content maps, once. */
interface Corpus {
  readonly checked: readonly Checked[];
  readonly journeyed: readonly Journeyed[];
  readonly played: ReadonlyMap<string, Played>;
}

let corpus: Promise<Corpus> | null = null;

/** Every content map read once: checked as it ships and as the copy the editor opens, then the copy
 *  taken through the journey. */
function readCorpus(): Promise<Corpus> {
  corpus ??= readEveryMap();
  return corpus;
}

/** What the editor's checks read of the content. */
interface Content {
  readonly names: MapContentNames;
  readonly ground: GroundTable;
  readonly isHeadquarters: HeadquartersTest;
  readonly houseWater: HouseWaterOf;
  readonly links: LinkRules;
  readonly houseTribe: (house: string, level: number) => string | undefined;
  readonly isMonster: MonsterTest;
}

/** Every finding the editor gives `model`: the game's stages, the checks of the ground and the
 *  editor's own checks. */
function findingsOf(
  model: MapModel,
  { names, ground, isHeadquarters, houseWater, links, houseTribe, isMonster }: Content,
): Finding[] {
  const game = gameStageFindings(model, names, ({ terrain }) => decodedTerrainOf(terrain));
  const { width, height, names: terrainNames, lanes } = model.main.terrain;
  const groundLanes = { names: terrainNames.patterns, a: lanes.groundA, b: lanes.groundB };
  const lattice = groundLatticeOf(width, height, groundLanes, ground);
  const own = createProblemChecker(
    mapChecks(model, { isHeadquarters, links, houseTribe, isMonster }),
  ).refresh(model);
  const onGround = groundFindings(model, mapGround(lattice, width, height), { isHeadquarters, houseWater });
  return [...game.findings, ...onGround, ...own];
}

/** Per stage of the game, how many refusals: `stage n`. */
function perStage(stages: readonly { readonly stage: string; readonly count: number }[]): string[] {
  return stages.map(({ stage, count }) => `${stage} ${count}`);
}

async function readEveryMap(): Promise<Corpus> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the content has no names to check maps against');
  const { real, merge } = await loadContentUnderTest();
  const { isHeadquarters, houseWater, linkRules, houseType, isMonster } = playerChoices(real, {
    content: (_kind, id) => id,
    stance: (stance) => stance,
  });
  const tribeSlugs = new Map(real.tribes.map((tribe) => [tribe.typeId, tribe.id]));
  const houseTribe = (house: string, level: number): string | undefined => {
    const tribe = houseType(house, level)?.tribe;
    return tribe === undefined ? undefined : tribeSlugs.get(tribe);
  };
  const content: Content = {
    names,
    ground: mapGroundTable(ir),
    isHeadquarters,
    houseWater,
    links: linkRules,
    houseTribe,
    isMonster,
  };
  const journeyContent = {
    rules: groundRules(conversionViewUnderTest(), transitionRecordsUnderTest()),
    kinds: landscapeKinds(merge.content),
    isHeadquarters,
  };
  const lowering = loweringRowsOf(ir);
  const checked: Checked[] = [];
  const journeyed: Journeyed[] = [];
  const played = new Map<string, Played>();
  for (const id of mapIds().filter((stem) => !stem.includes('.'))) {
    const served = await loadMapDocuments(id, names, servedFile, false);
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
    const deps: MapSaveDeps = {
      stamp: SAVED,
      assetFile: (asset) => served.assets.get(asset),
      content: lowering,
    };
    const save = saveMap(copy, [], null, deps);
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

    // The journey: the edits, a save over the first and both read back as the editor opens a map.
    const generation = copy.generation;
    const edits = makeJourneyEdits(copy, journeyContent);
    const second = saveMap(copy, copy.edited(generation), save.saved, deps);
    const files = storedFiles(save, second);
    const [before, after] = await Promise.all([
      loadMapDocuments(COPY.id, names, storeFetch(storedFiles(save, null)), true),
      loadMapDocuments(COPY.id, names, storeFetch(files), true),
    ]);
    journeyed.push({
      id,
      unexpected:
        before.map === null || after.map === null
          ? ['the copy does not open again']
          : journeyDifferences(before.map, after.map, edits),
      made: {
        placed: edits.placed !== null,
        removed: edits.removed !== null,
        start: edits.moved.size > 0,
        rule: edits.rule !== null,
        text: edits.text !== null,
        subMap: edits.subStamp !== null,
      },
    });
    if (PLAYED_MAPS.includes(id))
      played.set(id, { files, facts: worldFacts(modelWorld(copy, { ir, content: merge.content })) });
  }
  const out = process.env.ON_CHECK_COUNTS;
  if (out !== undefined) writeFileSync(out, `${JSON.stringify(countsOf(checked), null, 1)}\n`);
  return { checked, journeyed, played };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))("the editor's check of the content maps", () => {
  let maps: readonly Checked[] = [];
  beforeAll(async () => {
    maps = (await readCorpus()).checked;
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

describe.runIf(hasRealIr() && existsSync(mapsDir()))(
  'the journey of every content map through the editor',
  () => {
    let read: Corpus | null = null;
    beforeAll(async () => {
      read = await readCorpus();
    }, CORPUS_TIMEOUT_MS);

    it('opens again holding exactly its edits after a save over the first', () => {
      const journeyed = read?.journeyed ?? [];
      // Every edit was made on some map, so none of them went untested.
      const edits = ['placed', 'removed', 'start', 'rule', 'text', 'subMap'] as const;
      const unmade = edits.filter((edit) => !journeyed.some((map) => map.made[edit]));
      expect([journeyed.length > 0, unmade]).toEqual([true, []]);
      expect(journeyed.flatMap(({ id, unexpected }) => unexpected.map((line) => `${id}: ${line}`))).toEqual(
        [],
      );
    });

    it.each(PLAYED_MAPS)(
      '%s: builds from what it saved the world its documents build, and plays',
      async (mapId) => {
        const saved = read?.played.get(mapId);
        if (saved === undefined) throw new Error(`${mapId} is not a content map`);
        const ir = rawIrUnderTest() as ContentIr;
        const { merge } = await loadContentUnderTest();
        const fetchFile = storeFetch(saved.files);
        // The game's own way to a map's documents, as it starts a match on it.
        const [terrain, lowered] = await Promise.all([
          loadTerrainMap(COPY.id, fetchFile),
          loadMapScript(COPY.id, ir, fetchFile),
        ]);
        if (terrain === null || lowered === null) throw new Error(`the saved copy of ${mapId} does not load`);
        const sim = journeyWorld(terrain, lowered, { ir, content: merge.content });
        expect(worldFacts(sim)).toEqual(saved.facts);
        sim.run(JOURNEY_TICKS);
        expect(sim.checkInvariants()).toEqual([]);
      },
      PLAY_TIMEOUT_MS,
    );
  },
);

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
