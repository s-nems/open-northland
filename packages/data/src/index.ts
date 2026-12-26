export * from './base64.js';
export * from './bob-atlases.js';
export * from './building-looks.js';
export * from './cadaver.js';
export * from './catalog/animal-locomotion.js';
export * from './catalog/carried-load-band.js';
export * from './catalog/chest-types.js';
export * from './catalog/learned-good-includes.js';
export * from './catalog/legacy-house-names.js';
export * from './catalog/legacy-unit-names.js';
export * from './catalog/person-identities.js';
export * from './catalog/resource-yield-goods.js';
export * from './catalog/trade-limits.js';
export * from './catalog/wall-families.js';
export * from './catalog/wall-pieces.js';
export * from './content-joins.js';
export * from './fingerprint/content.js';
export * from './fingerprint/fnv.js';
export * from './fingerprint/json.js';
export * from './fingerprint/terrain.js';
export * from './footprint.js';
export * from './formation.js';
export * from './ground-lattice.js';
export * from './harvest-objects.js';
export * from './hex-distance.js';
export * from './job-atomics.js';
export * from './languages.js';
export * from './lookup.js';
export * from './map-folder/index.js';
export * from './map-lobby.js';
export * from './missions/index.js';
export { PERSONAL_NAMES } from './names/index.js';
export * from './own-people.js';
export * from './people-table.js';
export * from './played-job.js';
export * from './schema/account/account.js';
export * from './schema/account/email.js';
export * from './schema/account/errors.js';
export * from './schema/account/name.js';
export * from './schema/account/requests.js';
export * from './schema/account/sign-in-page.js';
export * from './schema/catalog/browse.js';
export * from './schema/catalog/conversion.js';
export * from './schema/catalog/entry.js';
export * from './schema/catalog/id.js';
export * from './schema/index.js';
export * from './schema/news/news.js';
export * from './schema/news/online-players.js';
export * from './schema/news/release-feed.js';
export { instant, type Validated } from './schema/news/validated.js';
export * from './schema/ranked/ladder.js';
export * from './schema/ranked/points.js';
export * from './schema/ranked/queries.js';
export * from './schema/ranked/rating.js';
export * from './schema/ranked/relays.js';
export * from './schema/ranked/report.js';
export * from './schema/ranked/settings.js';
export * from './schema/ranked/ticket.js';
export * from './schema/report/report.js';
export * from './script-lines/index.js';
export * from './technology.js';

import { z } from 'zod';
import { validateCrossReferences } from './cross-references/validate.js';
import { ContentSet, IR_VERSION } from './schema/index.js';

/** Parse and validate one assembled content set; throws a zod error with a readable path. */
export function parseContentSet(raw: unknown): ContentSet {
  const set = ContentSet.parse(raw);
  validateCrossReferences(set);
  return set;
}

/** The lanes of a content set a loader overlays. */
const OverlaidLanes = z.strictObject({
  goods: ContentSet.shape.goods,
  jobs: ContentSet.shape.jobs,
  buildings: ContentSet.shape.buildings,
  landscape: ContentSet.shape.landscape,
});

/** `set`, already validated, with `lanes` in place of its own: only those are read again, with every
 *  reference between the lanes. */
export function withOverlaidLanes(set: ContentSet, lanes: z.input<typeof OverlaidLanes>): ContentSet {
  const overlaid = { ...set, ...OverlaidLanes.parse(lanes) };
  validateCrossReferences(overlaid);
  return overlaid;
}

/** Generated content written by another build: regenerating `content/` fixes it, unlike a schema break. */
export class StaleContentError extends Error {}

/** Parse the content set the pipeline generated (`content/ir.json`). A document stamped with another IR
 *  version, or missing a lane the pipeline always writes, was written by another build and is rejected
 *  with {@link StaleContentError} rather than loaded. */
export function parseGeneratedContentSet(raw: unknown): ContentSet {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    const version = generatedVersion(raw);
    if (version !== undefined && version !== IR_VERSION) {
      throw new StaleContentError(
        `generated content reports IR ${String(version)}, this build reads ${IR_VERSION}: regenerate it with this build`,
      );
    }
    const missing = Object.keys(ContentSet.shape).filter((lane) => !Object.hasOwn(raw, lane));
    if (missing.length > 0) {
      throw new StaleContentError(
        `generated content lacks ${missing.join(', ')}: regenerate it with this build`,
      );
    }
  }
  return parseContentSet(raw);
}

/** The document's numeric `manifest.version`; any other shape is left to the schema error. */
function generatedVersion(raw: object): number | undefined {
  const manifest = 'manifest' in raw ? raw.manifest : undefined;
  if (typeof manifest !== 'object' || manifest === null || !('version' in manifest)) return undefined;
  return typeof manifest.version === 'number' ? manifest.version : undefined;
}
