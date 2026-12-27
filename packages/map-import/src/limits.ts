import { DEFAULT_CIF_DECODE_UNITS } from '@open-northland/formats/cif';
import { DEFAULT_HYPERTEXT_CHARACTERS } from '@open-northland/formats/hypertext';

export const MIB = 1024 * 1024;
const MEGAPIXEL = 1024 * 1024;

/** The largest checked campaign consumes 1,283,400 characters including picture discovery.
 * Four per-map budgets leave room for larger packs without allowing unlimited include expansion. */
const DEFAULT_TOTAL_HYPERTEXT_CHARACTERS = 4 * DEFAULT_HYPERTEXT_CHARACTERS;

/** Upper bounds on one untrusted import, checked before and while it unpacks. */
export interface ImportLimits {
  /** Bytes of the archive file itself. */
  readonly archiveBytes: number;
  /** Bytes of every kept entry together, nested archives included, and in a solid RAR of every other
   *  entry too. */
  readonly unpackedBytes: number;
  /** Bytes of one entry, declared or actual. */
  readonly entryBytes: number;
  /** Entries listed by the archive and every nested one, kept or not. */
  readonly entries: number;
  /** Path segments of one kept entry, its file name and any nested archive's prefix included. */
  readonly depth: number;
  /** Cells (`width * height`) of one map's grid, checked against its `lsiz` before a lane unpacks. */
  readonly cells: number;
  /** Cells retained across every decoded map in one tree. */
  readonly totalCells: number;
  /** Pixels (`width * height`) of one picture, checked against its header before it decodes. */
  readonly picturePixels: number;
  /** Processed briefing characters per map, including include expansion and picture discovery. */
  readonly hypertextCharacters: number;
  /** Processed briefing characters across the complete pack. */
  readonly totalHypertextCharacters: number;
  /** Weighted offset visits plus scanned string bytes in one CIF; bounds line and text expansion. */
  readonly cifDecodeUnits: number;
  /** CIF processing and decoded text retained across the complete pack. */
  readonly totalCifDecodeUnits: number;
}

/** Byte bounds leave several times the largest known import: a player's campaign holds a single
 *  `map.dat` of about 30 MB, while the culturesnation catalogue's largest archive unpacks to 20 MB
 *  with a largest entry of 5.7 MB. The cell bounds below, not these, bound what a decode builds.
 *  One catalogue archive lists at most 2367 entries, and a map folder sits at most three deep. */
const DEFAULT_ARCHIVE_BYTES = 256 * MIB;
const DEFAULT_UNPACKED_BYTES = 512 * MIB;
const DEFAULT_ENTRY_BYTES = 128 * MIB;
const DEFAULT_ENTRIES = 5000;
const DEFAULT_DEPTH = 8;
/** The largest known map is 500x500 cells. About four times its area leaves room for bigger custom
 *  maps while the per-cell arrays a decode builds, several at four half-cells per cell, stay in the
 *  low hundreds of megabytes. */
const DEFAULT_CELLS = 1024 * 1024;
/** Four maximum-size maps, or sixteen 500x500 maps, per pack. This bounds retained terrain lanes
 *  across a campaign independently of the highly compressible input bytes; it is not a byte cap. */
const DEFAULT_TOTAL_CELLS = 4 * DEFAULT_CELLS;
/** Map and briefing pictures are menu-sized; 16 Mpx is far above them and bounds one picture's
 *  RGBA expansion at 64 MiB. */
const DEFAULT_PICTURE_PIXELS = 16 * MEGAPIXEL;

export const DEFAULT_IMPORT_LIMITS: ImportLimits = {
  archiveBytes: DEFAULT_ARCHIVE_BYTES,
  unpackedBytes: DEFAULT_UNPACKED_BYTES,
  entryBytes: DEFAULT_ENTRY_BYTES,
  entries: DEFAULT_ENTRIES,
  depth: DEFAULT_DEPTH,
  cells: DEFAULT_CELLS,
  totalCells: DEFAULT_TOTAL_CELLS,
  picturePixels: DEFAULT_PICTURE_PIXELS,
  hypertextCharacters: DEFAULT_HYPERTEXT_CHARACTERS,
  totalHypertextCharacters: DEFAULT_TOTAL_HYPERTEXT_CHARACTERS,
  cifDecodeUnits: DEFAULT_CIF_DECODE_UNITS,
  totalCifDecodeUnits: 4 * DEFAULT_CIF_DECODE_UNITS,
};

/** No bound at all, for a trusted source such as the mod tree the pipeline converts. */
export const NO_IMPORT_LIMITS: ImportLimits = {
  archiveBytes: Number.POSITIVE_INFINITY,
  unpackedBytes: Number.POSITIVE_INFINITY,
  entryBytes: Number.POSITIVE_INFINITY,
  entries: Number.POSITIVE_INFINITY,
  depth: Number.POSITIVE_INFINITY,
  cells: Number.POSITIVE_INFINITY,
  totalCells: Number.POSITIVE_INFINITY,
  picturePixels: Number.POSITIVE_INFINITY,
  hypertextCharacters: Number.POSITIVE_INFINITY,
  totalHypertextCharacters: Number.POSITIVE_INFINITY,
  cifDecodeUnits: Number.POSITIVE_INFINITY,
  totalCifDecodeUnits: Number.POSITIVE_INFINITY,
};
