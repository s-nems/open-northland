import { existsSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { mapGroundTable } from '@open-northland/content/map/ground';
import { loadMapScript, loadTerrainMap } from '@open-northland/content/map/loader';
import { mapFilePath } from '@open-northland/content/map-source/files';
import { savedCheck } from '@open-northland/content/map-source/installed';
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
import { type BuildingHouse, type LinkRules, landscapeKinds } from '@open-northland/editor/objects';
import type { HeadquartersTest, MonsterTest } from '@open-northland/editor/players';
import { groundRules } from '@open-northland/editor/terrain';
import {
  type GroundTable,
  groundLatticeOf,
  isRefusalReason,
  loweringRowsOf,
  type MapContentNames,
} from '@open-northland/map-format';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { playerChoices } from '../../../../editor-ui/src/units/choices.js';
import {
  groundViewUnderTest,
  hasRealIr,
  loadContentUnderTest,
  mapsDir,
  rawIrUnderTest,
  servedContentFile,
  transitionRecordsUnderTest,
} from '../helpers.js';
import {
  JOURNEY_TICKS,
  journeyDifferences,
  journeyWorld,
  makeJourneyEdits,
  modelWorld,
  worldFacts,
} from './editor-journey.js';

/**
 * A few content maps as the editor opens them, read once for both parts of this file; the format's own
 * checks run over every map in `maps/map-start-check.test.ts`. The editor's check: a map the game ships
 * has no row that blocks play, and the copy the editor opens of it blocks play exactly where the game
 * refuses that copy once saved, its documents read through every stage of the loader. The journey: the
 * copy takes one edit per stage, is saved over its first save and opened again, and holds exactly those
 * edits; one edited copy builds, from what it saved, the world the editor's documents build, and plays.
 */

/** The smallest map, a skirmish, and a scenario with rules and sub-maps: between them they hold something
 *  for each edit of the journey. */
const SAMPLE_MAPS: readonly string[] = ['demo_mainmenu_10', 'magiczny_las', 'mroczny_swiat'];
/** The map whose edited copy plays. */
const PLAYED_MAP = 'mroczny_swiat';
/** Reading and checking each map twice, saving each copy twice and reading it back twice; a hang guard
 *  sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 300_000;
/** Building the played map's world and running it. */
const PLAY_TIMEOUT_MS = 120_000;
const COPY = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  made: { release: 'dev', at: '2026-11-27T10:00:00Z' },
  pack: 'ab'.repeat(32),
};
const SAVED = { release: 'dev', at: '2026-11-27T11:00:00Z' };
const STAMP = { pack: COPY.pack, release: SAVED.release, build: 'test' };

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

/** Everything this file reads of the sample maps, once. */
interface Corpus {
  readonly checked: readonly Checked[];
  readonly journeyed: readonly Journeyed[];
  readonly played: Played | null;
}

let corpus: Promise<Corpus> | null = null;

/** Each sample map read once: checked as it ships and as the copy the editor opens, then the copy taken
 *  through the journey. */
function readCorpus(): Promise<Corpus> {
  corpus ??= readSampleMaps();
  return corpus;
}

/** What the editor's checks read of the content. */
interface Content {
  readonly names: MapContentNames;
  readonly ground: GroundTable;
  readonly isHeadquarters: HeadquartersTest;
  readonly houseWater: HouseWaterOf;
  readonly links: LinkRules;
  readonly houseNation: (house: BuildingHouse) => string | undefined;
  readonly isMonster: MonsterTest;
}

/** Every finding the editor gives `model`: the game's stages, the checks of the ground and the
 *  editor's own checks. */
function findingsOf(
  model: MapModel,
  { names, ground, isHeadquarters, houseWater, links, houseNation, isMonster }: Content,
): Finding[] {
  const game = gameStageFindings(model, names, ({ terrain }) => decodedTerrainOf(terrain));
  const { width, height, names: terrainNames, lanes } = model.main.terrain;
  const groundLanes = { names: terrainNames.patterns, a: lanes.groundA, b: lanes.groundB };
  const lattice = groundLatticeOf(width, height, groundLanes, ground);
  const own = createProblemChecker(
    mapChecks(model, { isHeadquarters, links, houseNation, isMonster }),
  ).refresh(model);
  const onGround = groundFindings(model, mapGround(lattice, width, height), { isHeadquarters, houseWater });
  return [...game.findings, ...onGround, ...own];
}

/** Per stage of the game, how many refusals: `stage n`. */
function perStage(stages: readonly { readonly stage: string; readonly count: number }[]): string[] {
  return stages.map(({ stage, count }) => `${stage} ${count}`);
}

async function readSampleMaps(): Promise<Corpus> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the content has no names to check maps against');
  const { real, merge } = await loadContentUnderTest();
  const { isHeadquarters, houseWater, linkRules, houseNation, isMonster } = playerChoices(real, {
    content: (_kind, id) => id,
    stance: (stance) => stance,
  });
  const content: Content = {
    names,
    ground: mapGroundTable(ir),
    isHeadquarters,
    houseWater,
    links: linkRules,
    houseNation,
    isMonster,
  };
  const journeyContent = {
    rules: groundRules(groundViewUnderTest(), transitionRecordsUnderTest()),
    kinds: landscapeKinds(merge.content),
    isHeadquarters,
  };
  const lowering = loweringRowsOf(ir);
  const checked: Checked[] = [];
  const journeyed: Journeyed[] = [];
  let played: Played | null = null;
  for (const id of SAMPLE_MAPS) {
    const served = await loadMapDocuments(id, names, servedContentFile, false);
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
    const save = await saveMap(copy, [], null, deps);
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
    const second = await saveMap(copy, copy.edited(generation), save.saved, deps);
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
    if (id === PLAYED_MAP)
      played = { files, facts: worldFacts(modelWorld(copy, { ir, content: merge.content })) };
  }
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

  it("blocks play on no editor's copy of a shipped map, which plays as the map does", () => {
    const refused = maps.filter(({ copyRefusals }) => copyRefusals.length > 0);
    expect(refused.map(({ id, copyRefusals }) => `${id}: ${copyRefusals.join(', ')}`)).toEqual([]);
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
  'the journey of a content map through the editor',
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

    it(
      'builds from what it saved the world its documents build, and plays',
      async () => {
        const saved = read?.played ?? null;
        if (saved === null) throw new Error(`${PLAYED_MAP} was not read`);
        const ir = rawIrUnderTest() as ContentIr;
        const { merge } = await loadContentUnderTest();
        const fetchFile = storeFetch(saved.files);
        // The game's own way to a map's documents, as it starts a match on it.
        const [terrain, lowered] = await Promise.all([
          loadTerrainMap(COPY.id, fetchFile),
          loadMapScript(COPY.id, ir, fetchFile),
        ]);
        if (terrain === null || lowered === null)
          throw new Error(`the saved copy of ${PLAYED_MAP} does not load`);
        const sim = journeyWorld(terrain, lowered, { ir, content: merge.content });
        expect(worldFacts(sim)).toEqual(saved.facts);
        sim.run(JOURNEY_TICKS);
        expect(sim.checkInvariants()).toEqual([]);
      },
      PLAY_TIMEOUT_MS,
    );
  },
);
