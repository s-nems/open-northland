import type { MapContentNames } from '../content-names.js';
import type { MapDocuments, MapFiles } from '../files.js';
import { assetRefusals } from './assets.js';
import { contentNameIndex, contentNameRefusals } from './content.js';
import type { MapRefusal, MapWarning, ValidationStage } from './findings.js';
import { fitRefusals } from './fit.js';
import { identityRefusals } from './identity.js';
import { playableRefusals } from './playable.js';
import { readDocuments, sizeRefusals, versionRefusals } from './read.js';
import { referenceRefusals } from './references.js';
import { scopesOf } from './scope.js';
import { parseShapes } from './shape.js';
import { mapWarnings } from './warnings.js';

/**
 * What the loader makes of a map's files. A refused map does not play: `refusals` are every reason
 * its first failing stage found, the first of them the one a list shows. `map` holds the documents
 * of a map that passed the shape stage, so the editor can open a refused one as a draft.
 */
export type MapValidation =
  | { readonly ok: true; readonly map: MapDocuments; readonly warnings: readonly MapWarning[] }
  | {
      readonly ok: false;
      readonly stage: ValidationStage;
      readonly refusals: readonly MapRefusal[];
      readonly map: MapDocuments | null;
      readonly warnings: readonly MapWarning[];
    };

/** The stages a converted original skips: it is converted again at each content build, where a name
 *  the pack lacks becomes a raw line, and it keeps the seats it shipped with. */
const SKIPPED_FOR_ORIGINALS: ReadonlySet<ValidationStage> = new Set(['contentNames', 'playable']);

/**
 * Checks a map's files in the stages of the format, stopping at the first that refuses, against the
 * names of the running data pack. A copy without asset files skips the asset checks.
 */
export function validateMap(files: MapFiles, content: MapContentNames): MapValidation {
  const unreadable = (stage: ValidationStage, refusals: readonly MapRefusal[]): MapValidation => ({
    ok: false,
    stage,
    refusals,
    map: null,
    warnings: [],
  });
  const oversize = sizeRefusals(files);
  if (oversize.length > 0) return unreadable('size', oversize);
  const read = readDocuments(files);
  if (Array.isArray(read)) return unreadable('parse', read);
  const newer = versionRefusals(read);
  if (newer.length > 0) return unreadable('version', newer);
  const map = parseShapes(read);
  if (Array.isArray(map)) return unreadable('shape', map);

  const scopes = scopesOf(map);
  const index = contentNameIndex(content);
  const original = map.meta.origin.kind === 'original';
  const { assets } = files;
  const stages: readonly (readonly [ValidationStage, () => MapRefusal[]])[] = [
    ['identity', () => identityRefusals(map, scopes)],
    ['references', () => referenceRefusals(map, scopes)],
    ['contentNames', () => contentNameRefusals(map, scopes, index)],
    ['fit', () => fitRefusals(scopes)],
    ['assets', () => (assets === null ? [] : assetRefusals(map, assets))],
    ['playable', () => playableRefusals(map.main)],
  ];
  const warnings = mapWarnings(map, scopes, index);
  for (const [stage, check] of stages) {
    if (original && SKIPPED_FOR_ORIGINALS.has(stage)) continue;
    const refusals = check();
    if (refusals.length > 0) return { ok: false, stage, refusals, map, warnings };
  }
  return { ok: true, map, warnings };
}
