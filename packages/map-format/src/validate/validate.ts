import { currentNames } from '../content/aliases.js';
import type { MapContentNames } from '../content/names.js';
import type { MapAssetFile, MapDocuments, MapFiles } from '../files.js';
import { listedForMultiplayer } from '../meta.js';
import { FORMAT_STEPS, type FormatStep } from '../migrate/steps.js';
import type { ScriptDocument } from '../script/document.js';
import { assetRefusals } from './assets.js';
import { contentNameIndex, contentNameRefusals, ownFieldContentRefusals } from './content.js';
import { Findings, type MapRefusal, type MapWarning, type ValidationStage } from './findings.js';
import { fitRefusals } from './fit.js';
import { identityRefusals } from './identity.js';
import { playableRefusals } from './playable.js';
import { liftedDocuments, newerMapRefusals, parsedTexts, readDocuments, sizeRefusals } from './read.js';
import { referenceRefusals } from './references.js';
import { scopesOf } from './scope.js';
import { originalOnlyRefusals, parseShapes } from './shape.js';
import { mapWarnings } from './warnings.js';

/** What one stage refuses a map for: its first reasons, and at least how many more it has. The
 *  count is a least count: a stage stops looking where looking further would only count. */
export interface StageRefusals {
  readonly stage: ValidationStage;
  readonly refusals: readonly MapRefusal[];
  readonly omitted: number;
}

/** A map's warnings: the first of them, and how many more there are. */
export interface MapWarnings {
  readonly warnings: readonly MapWarning[];
  readonly omittedWarnings: number;
}

/**
 * What the loader makes of a map's files. A refused map does not play: `refusals` are the reasons of
 * its first failing stage, the first of them the one a list shows. `map` holds the documents of a
 * map that passed the shape stage, so the editor can open a refused one as a draft.
 */
export type MapValidation =
  | ({ readonly ok: true; readonly map: MapDocuments } & MapWarnings)
  | ({ readonly ok: false; readonly map: MapDocuments | null } & StageRefusals & MapWarnings);

type AssetFiles = ReadonlyMap<string, MapAssetFile> | null;

/**
 * Why a script that came from outside this build's own conversion is refused at the shape stage: it
 * holds what only a converted original holds, a siege, whatever its meta document says it is. Null for
 * one that holds none. A room refuses a peer's copy by it.
 */
export function outsideCopyRefusal(script: ScriptDocument): StageRefusals | null {
  const refusals = new Findings<MapRefusal>();
  originalOnlyRefusals(refusals, script, null);
  return refusals.empty ? null : { stage: 'shape', refusals: refusals.listed, omitted: refusals.omitted };
}

/** The stages a converted original skips: it keeps the seats it shipped with. It is converted again at
 *  each content build, which leaves out a line naming content the pack lacks, so of the content stage it runs
 *  only the check of what the conversion adds to a placed person. */
const SKIPPED_FOR_ORIGINALS: ReadonlySet<ValidationStage> = new Set(['playable']);
const NO_WARNINGS: MapWarnings = { warnings: [], omittedWarnings: 0 };

/**
 * Checks a map's files in the stages of the format, stopping at the first that refuses, against the
 * names of the running data pack; a map of an older format is lifted by `steps` first, and a renamed
 * name is read as the name it has now (`content.aliases`), in the documents it returns too. Never
 * throws on any input, and lists a bounded number of findings.
 */
export function validateMap(
  files: MapFiles,
  content: MapContentNames,
  steps: readonly FormatStep[] = FORMAT_STEPS,
): MapValidation {
  const map = readMapDocuments(files, steps);
  if ('stage' in map) return { ok: false, ...map, map: null, ...NO_WARNINGS };

  const named = currentNames(map, content.aliases);
  const warnings = warningsOf(named, content);
  const [refused] = refusingStages(named, files.assets, content);
  return refused === undefined
    ? { ok: true, map: named, ...warnings }
    : { ok: false, map: named, ...refused, ...warnings };
}

/**
 * A map's documents as their schemas parse them, a map of an older format lifted by `steps` first:
 * the stages of {@link validateMap} up to the shape stage, which read no content names, or the
 * refusals of the first that refuses. Never throws.
 */
export function readMapDocuments(
  files: MapFiles,
  steps: readonly FormatStep[] = FORMAT_STEPS,
): MapDocuments | StageRefusals {
  const unreadable = (stage: ValidationStage, refusals: Findings<MapRefusal>): StageRefusals => ({
    stage,
    refusals: refusals.listed,
    omitted: refusals.omitted,
  });
  const newer = newerMapRefusals(files);
  if (!newer.empty) return unreadable('version', newer);
  const oversize = sizeRefusals(files);
  if (!oversize.empty) return unreadable('size', oversize);
  const lifted = liftedDocuments(parsedTexts(files), steps);
  if (lifted instanceof Findings) return unreadable('version', lifted);
  const read = readDocuments(lifted, files.copy);
  if (read instanceof Findings) return unreadable('parse', read);
  const map = parseShapes(read);
  return map instanceof Findings ? unreadable('shape', map) : map;
}

/**
 * Every stage after the shape stage that refuses a map whose documents parsed, in stage order: all
 * the rows that block play, where {@link validateMap} stops at the first stage. `assets` are the
 * map's asset files, null to leave the asset stage out.
 */
export function mapStageRefusals(
  map: MapDocuments,
  assets: AssetFiles,
  content: MapContentNames,
): StageRefusals[] {
  return [...refusingStages(currentNames(map, content.aliases), assets, content)];
}

/**
 * What a whole map whose documents parsed loads with: the warnings {@link validateMap} gives beside
 * its refusals, whether or not a stage refuses it.
 */
export function mapDocumentWarnings(map: MapDocuments, content: MapContentNames): MapWarnings {
  return warningsOf(currentNames(map, content.aliases), content);
}

function warningsOf(map: MapDocuments, content: MapContentNames): MapWarnings {
  const all = mapWarnings(map, scopesOf(map), contentNameIndex(content));
  return { warnings: all.listed, omittedWarnings: all.omitted };
}

/** The stages from identity on that refuse `map`, in order, each run only once the caller asks for it. */
function* refusingStages(
  map: MapDocuments,
  assets: AssetFiles,
  content: MapContentNames,
): Generator<StageRefusals> {
  const scopes = scopesOf(map);
  const index = contentNameIndex(content);
  const original = map.meta.origin.kind === 'original';
  const stages: readonly (readonly [ValidationStage, () => Findings<MapRefusal>])[] = [
    ['identity', () => identityRefusals(map, scopes)],
    ['references', () => referenceRefusals(map, scopes)],
    [
      'contentNames',
      () => (original ? ownFieldContentRefusals(scopes, index) : contentNameRefusals(map, scopes, index)),
    ],
    ['fit', () => fitRefusals(scopes, listedForMultiplayer(map.meta.listing.types))],
    ['assets', () => (assets === null ? new Findings() : assetRefusals(map.meta.assets, assets))],
    ['playable', () => playableRefusals(map.main)],
  ];
  for (const [stage, check] of stages) {
    if (original && SKIPPED_FOR_ORIGINALS.has(stage)) continue;
    const refusals = check();
    if (!refusals.empty) yield { stage, refusals: refusals.listed, omitted: refusals.omitted };
  }
}
