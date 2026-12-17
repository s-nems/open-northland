/** The format version every document of a map is written in, independent of `IR_VERSION`. Release
 *  0.9.0 froze version 1; a release that changes the format raises this and adds the step from the version before (`migrate/steps.ts`). */
export const MAP_FORMAT_VERSION = 2;

/** What every format version keeps of a map, so any release tells a newer map and names the release
 *  that saved it: the meta file is JSON, holds `header.format`, an integer, and may hold
 *  `identity.saved.release`, a string. Nothing else of a map is read before its version. */
export interface VersionEnvelope {
  readonly format: number;
  /** Empty when the meta document names none, as a converted original's does not, or names one that
   *  is no release's name (`RELEASE_PATTERN`). */
  readonly release: string;
}

/** The first format version; a document that names a lower one names none. */
export const FIRST_MAP_FORMAT = 1;

/** Every format a published release wrote, from the first on, each with the SHA-256 of its corpus's
 *  `SHA256SUMS`, which pins its contract, schemas, maps and what they lower to. A released format is
 *  frozen and a later format lifts it by a step (MAP-FORMAT.md "Changing the format"); the release
 *  that ships a format adds it here with the digest `test/support/freeze.ts` prints. */
export const RELEASED_MAP_FORMATS: Readonly<Record<number, string>> = {
  1: '23d2a865aa60c1ad0ba54db7ce25466b1ada30db2a1514622929e227c0769e20',
};

/** The highest format a published release wrote, below {@link FIRST_MAP_FORMAT} while none has. */
export const RELEASED_MAP_FORMAT: number = Math.max(
  FIRST_MAP_FORMAT - 1,
  ...Object.keys(RELEASED_MAP_FORMATS).map(Number),
);

/** The game's version string as a map names it: what a release's name may hold, and nothing a
 *  hostile file could fill a message with. */
export const RELEASE_PATTERN = /^[0-9A-Za-z.+-]{1,32}$/;

/** The format `document`, a document as JSON, says it is written in; null when it says none. */
export function documentFormat(document: unknown): number | null {
  const header = isRecord(document) ? document.header : undefined;
  const format = isRecord(header) ? header.format : undefined;
  return typeof format === 'number' && Number.isSafeInteger(format) ? format : null;
}

/** The envelope of a meta document as JSON, null for one without a format. */
export function versionEnvelopeOf(meta: unknown): VersionEnvelope | null {
  const format = documentFormat(meta);
  if (format === null || !isRecord(meta)) return null;
  const saved = isRecord(meta.identity) ? meta.identity.saved : undefined;
  const release = isRecord(saved) ? saved.release : undefined;
  return { format, release: typeof release === 'string' && RELEASE_PATTERN.test(release) ? release : '' };
}

/** The envelope of a meta document's text, null for a text that is no JSON or holds no format. */
export function versionEnvelope(metaText: string): VersionEnvelope | null {
  try {
    return versionEnvelopeOf(JSON.parse(metaText));
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
