import { z } from 'zod';
import { HypertextAlign, HypertextBlock } from '../schema/gui/hypertext.js';
import { boundedLists, MAX_LIST_ENTRIES } from './bounded.js';
import { holdsEntries, languageRecord, numberedRecord } from './canonical.js';
import { documentHeader } from './header.js';
import { AssetId, Label, PageId, TextId } from './ids.js';

const MAX_BLANK_LINES = 20;
/** A converted page names its picture by file, the asset's id with this extension. */
const PICTURE_FILE_EXTENSION = '.png';

/** The file a converted page's picture block names asset `id` by. */
export function convertedPictureFile(id: AssetId): string {
  return `${id}${PICTURE_FILE_EXTENSION}`;
}

/** The asset a converted page's picture file names; a picture block's file always ends in `.png`. */
export function convertedPictureAsset(file: string): string {
  return file.slice(0, -PICTURE_FILE_EXTENSION.length);
}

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

/** A page's label is the name the author and the rules see; the player never sees it. */
const pageName = { id: PageId, label: Label };

/** A page made in the editor: one layout, its texts translated in the strings document. */
const LayoutPage = z.strictObject({ ...pageName, layout: z.array(PageBlock) });

/** A converted page as the game renders it today, per language; a picture block's `file` is
 *  `<assetId>.png`. A page with no language stands for one a converted script names and its folder
 *  lacks. */
const ConvertedPage = z.strictObject({
  ...pageName,
  converted: languageRecord(z.array(HypertextBlock)),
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
