import type { MapCopyVerdict } from '@open-northland/map-import/map-compare';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';

/** Why the desktop's maps folder holds an entry the game cannot use, as the shell tells it
 *  (`packages/desktop/src/maps/folders/problems.ts`); every reason names the entry, never a path. */
export type MapsFolderProblem = { readonly name: string } & (
  | {
      readonly reason:
        | 'notMap'
        | 'severalMaps'
        | 'damaged'
        | 'newer'
        | 'foreignId'
        | 'journal'
        | 'unreadable';
    }
  | { readonly reason: 'link' | 'tooLarge'; readonly file: string | null }
  | {
      readonly reason: 'json';
      readonly file: string;
      readonly line: number | null;
      readonly column: number | null;
    }
  | { readonly reason: 'document'; readonly file: string; readonly path: string }
  | { readonly reason: 'missingFile'; readonly file: string }
  | { readonly reason: 'sameMap'; readonly sameAs: string; readonly comparison: MapCopyVerdict | null }
);

/** What the shell lists of the maps folder beyond the records: the maps it serves from a zip in
 *  place, by map id with the zip's file name, and every entry it cannot use. */
export interface MapsFolderListing {
  readonly zips: ReadonlyMap<string, string>;
  readonly problems: readonly MapsFolderProblem[];
}

const PLAIN_REASONS = new Set([
  'notMap',
  'severalMaps',
  'damaged',
  'newer',
  'foreignId',
  'journal',
  'unreadable',
]);
const VERDICTS: readonly MapCopyVerdict[] = ['newer', 'older', 'identical', 'diverged'];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;
const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

/** One problem as the shell sent it, or null for a shape this page does not read. */
function problemOf(raw: unknown): MapsFolderProblem | null {
  if (!isRecord(raw) || !text(raw.name)) return null;
  const { name, reason, file } = raw;
  if (typeof reason !== 'string') return null;
  if (PLAIN_REASONS.has(reason)) return { name, reason } as MapsFolderProblem;
  if (reason === 'link' || reason === 'tooLarge') return { name, reason, file: text(file) ? file : null };
  if (!text(file) && reason !== 'sameMap') return null;
  const named = String(file);
  if (reason === 'json')
    return { name, reason, file: named, line: count(raw.line), column: count(raw.column) };
  if (reason === 'document')
    return { name, reason, file: named, path: typeof raw.path === 'string' ? raw.path : '' };
  if (reason === 'missingFile') return { name, reason, file: named };
  if (reason === 'sameMap' && text(raw.sameAs)) {
    const comparison = VERDICTS.find((verdict) => verdict === raw.comparison) ?? null;
    return { name, reason, sameAs: raw.sameAs, comparison };
  }
  return null;
}

/** The listing the shell answered a scan with; an item it does not read is left out. */
export function mapsFolderListing(raw: unknown): MapsFolderListing {
  const listing = isRecord(raw) ? raw : {};
  const zips = new Map<string, string>();
  for (const zip of Array.isArray(listing.zips) ? listing.zips : [])
    if (isRecord(zip) && text(zip.mapId) && text(zip.name)) zips.set(zip.mapId, zip.name);
  const problems = (Array.isArray(listing.problems) ? listing.problems : []).flatMap((item: unknown) => {
    const problem = problemOf(item);
    return problem === null ? [] : [problem];
  });
  return { zips, problems };
}

export const NO_MAPS_FOLDER: MapsFolderListing = { zips: new Map(), problems: [] };

/**
 * Asks the desktop shell to read its maps folder again, as a list of maps is shown, and answers what
 * it found beyond the records; nothing in a browser or when the shell fails, so a list still shows.
 */
export async function scannedMapsFolder(): Promise<MapsFolderListing> {
  const maps = desktopMaps();
  if (maps === null) return NO_MAPS_FOLDER;
  try {
    return mapsFolderListing(await maps.scanFolder());
  } catch {
    return NO_MAPS_FOLDER;
  }
}
