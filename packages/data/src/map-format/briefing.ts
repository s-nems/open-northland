import { z } from 'zod';
import {
  HypertextAlign,
  HypertextBlank,
  HypertextCallback,
  HypertextIconRow,
  HypertextParagraph,
  HypertextPicture,
} from '../schema/gui/hypertext.js';
import { boundedLists, MAX_LIST_ENTRIES } from './bounded.js';
import { holdsEntries, languageRecord, numberedRecord } from './canonical.js';
import { documentHeader } from './header.js';
import { ASSET_ID_HEX_DIGITS, AssetId, Label, MAX_LABEL_CHARS, PageId, TextId } from './ids.js';
import { clipText } from './strings.js';

const MAX_BLANK_LINES = 20;
/** A converted page names its picture by file, the asset's id with this extension. */
const PICTURE_FILE_EXTENSION = '.png';

/** The file a converted page's picture block names asset `id` by. */
export function convertedPictureFile(id: AssetId): string {
  return `${id}${PICTURE_FILE_EXTENSION}`;
}

/** The asset a converted page's picture file names; the schema admits only `<assetId>.png`. */
export function convertedPictureAsset(file: string): AssetId {
  return file.slice(0, -PICTURE_FILE_EXTENSION.length);
}

/** A converted page's picture, named by the asset that holds it. */
const ConvertedPicture = HypertextPicture.extend({
  file: z.string().regex(new RegExp(`^[0-9a-f]{${ASSET_ID_HEX_DIGITS}}\\${PICTURE_FILE_EXTENSION}$`)),
});

/** A block of a converted page: a hypertext block whose picture is one of the map's assets. */
const ConvertedBlock = z.discriminatedUnion('kind', [
  HypertextParagraph,
  HypertextBlank,
  ConvertedPicture,
  HypertextIconRow,
  HypertextCallback,
]);

/** The clip number of a converted page's voice callback `[2000, clip, 0]`, in decimal. */
const ClipNumber = z.string().regex(/^(0|[1-9][0-9]*)$/);

const PageBlock = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['title', 'body']), text: TextId, align: HypertextAlign.optional() }),
  z.strictObject({ kind: z.literal('picture'), asset: AssetId }),
  /** One recording per language, in at least one. */
  z.strictObject({
    kind: z.literal('voice'),
    assets: languageRecord(AssetId).refine(holdsEntries, 'holds no language'),
  }),
  z.strictObject({ kind: z.literal('blank'), lines: z.number().int().min(1).max(MAX_BLANK_LINES) }),
]);
export type PageBlock = z.infer<typeof PageBlock>;

/** The first repeat of a label gets this number, the next one more. */
const FIRST_REPEAT = 2;

/** `label`, or with ` (2)`, ` (3)` once a page already took it, cut to fit; the taken labels grow by
 *  the answer. */
export function uniqueLabel(label: string, taken: Set<string>): string {
  let unique = label;
  for (let repeat = FIRST_REPEAT; taken.has(unique); repeat++) {
    const suffix = ` (${repeat})`;
    unique = `${clipText(label, MAX_LABEL_CHARS - suffix.length)}${suffix}`;
  }
  taken.add(unique);
  return unique;
}

/** The word before its number in the label of a converted page that shows no title. */
const UNTITLED_PAGE = 'Strona';

/** The label a converted page that shows no title takes: its number `n` of `pg<n>` after one word. */
export function untitledPageLabel(n: number): string {
  return `${UNTITLED_PAGE} ${n}`;
}

/** A page's label is the name the author and the rules see; the player never sees it. */
const pageName = { id: PageId, label: Label };

/** A page made in the editor: one layout, its texts translated in the strings document. */
const LayoutPage = z.strictObject({ ...pageName, layout: z.array(PageBlock) });

/** A converted page as the game renders it today, per language; a picture block's `file` is
 *  `<assetId>.png`. A page with no language stands for one a converted script names and its folder
 *  lacks. */
const ConvertedPage = z.strictObject({
  ...pageName,
  converted: languageRecord(z.array(ConvertedBlock)),
  /** Per language, the recording each voice callback's clip number plays; every language listed
   *  holds a clip. */
  voices: languageRecord(
    numberedRecord(ClipNumber, AssetId, MAX_LIST_ENTRIES).refine(holdsEntries, 'holds no clip'),
  )
    .refine(holdsEntries, 'holds no language')
    .optional(),
});

const Page = z.union([LayoutPage, ConvertedPage]);
export type Page = z.infer<typeof Page>;

export const BriefingDocument = boundedLists(
  z.strictObject({
    header: documentHeader('briefing'),
    pages: z.array(Page),
  }),
);
export type BriefingDocument = z.infer<typeof BriefingDocument>;
