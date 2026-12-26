import type { MapCopyVerdict } from './map-compare.js';

/** The reasons that say all there is to say of an entry. */
export const BARE_REASONS = [
  'notMap',
  'severalMaps',
  'damaged',
  'newer',
  'foreignId',
  'journal',
  'unreadable',
] as const;

/**
 * Why an entry of the desktop's maps folder lists as no map. The shell tells the page, by the entry's
 * name alone and never a path:
 * - `notMap`: a file or folder that holds no map's meta document;
 * - `severalMaps`: a folder with the meta documents of more than one map;
 * - `link`: a symbolic link, the entry or a map file in it (`file`);
 * - `tooLarge`: past the size limits of a map's zip or of a map file (`file`);
 * - `damaged`: a zip that does not read: cut short, locked, or with names no map's zip holds;
 * - `json`: a document that is no JSON text, at `line` and `column` where the text says;
 * - `document`: a document the format refuses, at `path` within it, empty for the whole document;
 * - `missingFile`: a document the map lacks;
 * - `newer`: a map of a newer format than this build reads;
 * - `foreignId`: a map id no editor map takes, or a converted original, which no file plays under its id;
 * - `sameMap`: a second place of the map that `sameAs` holds, and how its copy stands to that one;
 * - `journal`: a map folder with a `.saving.json` no save of this build wrote, left as it lies;
 * - `unreadable`: the disk refused a read.
 */
export type EntryProblem =
  | { readonly reason: (typeof BARE_REASONS)[number] }
  | { readonly reason: 'link' | 'tooLarge'; readonly file: string | null }
  | {
      readonly reason: 'json';
      readonly file: string;
      readonly line: number | null;
      readonly column: number | null;
    }
  | { readonly reason: 'document'; readonly file: string; readonly path: string }
  | { readonly reason: 'missingFile'; readonly file: string }
  | { readonly reason: 'sameMap'; readonly sameAs: string; readonly comparison: MapCopyVerdict | null };

/** A problem of the entry `name` of the maps folder. */
export type MapsFolderProblem = EntryProblem & { readonly name: string };
