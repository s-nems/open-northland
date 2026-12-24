import { diag } from '@open-northland/platform/log';
import {
  createSyntheticAtlasSource,
  type SpriteSheet,
  SYNTHETIC_BINDINGS,
  syntheticAtlasFrames,
} from '@open-northland/render';
import type { WorldTribes } from '../catalog/civilizations.js';
import { MissingAtlasError } from '../ir/load.js';
import { playedJobLookup } from '../ir/played-jobs.js';
import type { ContentIr } from '../ir/rows.js';
import type { GoodRef } from '../settler-gfx/index.js';
import type { WorldLooks } from './buildings.js';
import { type GrowingSpriteSheet, loadGrowingHumanSpriteSheet } from './human-sheet.js';

/** The reproducible synthetic atlas used when a checkout has no decoded graphics. */
export function syntheticSpriteSheet(): SpriteSheet {
  return {
    source: createSyntheticAtlasSource(),
    atlas: syntheticAtlasFrames(),
    bindings: SYNTHETIC_BINDINGS,
  };
}

/**
 * Load decoded world sprites for normal map and scene play. A checkout without decoded content falls back
 * to the reproducible hand-authored markers.
 */
export async function resolveSpriteSheet(
  /** The goods of the content set the sim will run - keys the per-good carry looks. The ids are
   *  content-relative, so only the entry that builds the sim knows them. */
  goods: readonly GoodRef[] = [],
  /** The civilizations this world fields; each brings its own building and settler pages. */
  tribes?: WorldTribes,
  /** Tribes that need settler looks only. */
  extraCharacterTribes?: readonly number[],
  /** The building looks the world draws. */
  looks?: WorldLooks,
  /** The IR to read; absent reads the served content without a map's custom peoples. */
  ir?: ContentIr | null,
): Promise<SpriteSheet> {
  return (await resolveGrowingSpriteSheet(goods, tribes, extraCharacterTribes, looks, ir)).sheet;
}

/** {@link resolveSpriteSheet} a civilization can join while it draws; the synthetic markers take none. */
export async function resolveGrowingSpriteSheet(
  goods: readonly GoodRef[] = [],
  tribes?: WorldTribes,
  extraCharacterTribes?: readonly number[],
  looks?: WorldLooks,
  ir?: ContentIr | null,
): Promise<GrowingSpriteSheet> {
  try {
    return await loadGrowingHumanSpriteSheet(goods, tribes, extraCharacterTribes, looks, ir);
  } catch (err) {
    if (!(err instanceof MissingAtlasError)) throw err;
    diag.warn(
      'content',
      'real atlas unavailable (is content/ populated?) - falling back to synthetic markers',
      err,
    );
    // Without content no job folds: each settler draws as his trade.
    const sheet = { ...syntheticSpriteSheet(), playedJobOf: playedJobLookup(null) };
    return { sheet, grow: async () => {}, growLooks: async () => false };
  }
}
