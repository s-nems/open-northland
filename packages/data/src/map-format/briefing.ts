import { z } from 'zod';
import {
  HypertextAlign,
  HypertextBlank,
  HypertextCallback,
  HypertextColor,
  HypertextIconRow,
  HypertextParagraph,
  HypertextPicture,
  type HypertextUserIcon,
} from '../schema/gui/hypertext.js';
import { subjectIcon } from '../schema/maps/briefing.js';
import { ASSET_EXTENSIONS, PICTURE_TYPES, type PictureAsset } from './assets.js';
import { boundedLists, MAX_LIST_ENTRIES } from './bounded.js';
import { holdsEntries, languageRecord, numberedRecord } from './canonical.js';
import { documentHeader } from './header.js';
import { ASSET_ID_HEX_DIGITS, AssetId, GroupId, Label, MAX_LABEL_CHARS, PageId, TextId } from './ids.js';
import type { Group } from './script.js';
import { clipText } from './strings.js';

/** The most empty lines one blank block of an editor page holds. */
export const MAX_BLANK_LINES = 20;

/** The file a converted page's picture block names asset `asset` by: its id with its type's
 *  extension. */
export function convertedPictureFile(asset: Pick<PictureAsset, 'id' | 'type'>): string {
  return `${asset.id}${ASSET_EXTENSIONS[asset.type]}`;
}

/** The asset a converted page's picture file names and the type its extension gives it. The schema
 *  admits only an asset id with a picture type's extension, so any other file is a caller's error. */
export function convertedPictureAsset(file: string): Pick<PictureAsset, 'id' | 'type'> {
  const dot = file.lastIndexOf('.');
  const extension = file.slice(dot);
  const type = PICTURE_TYPES.find((each) => ASSET_EXTENSIONS[each] === extension);
  if (dot < 0 || type === undefined) throw new Error(`map format: ${file} names no picture asset`);
  return { id: file.slice(0, dot), type };
}

const PICTURE_EXTENSIONS = PICTURE_TYPES.map((type) => `\\${ASSET_EXTENSIONS[type]}`).join('|');

/** A converted page's picture, named by the asset that holds it. */
const ConvertedPicture = HypertextPicture.extend({
  file: z.string().regex(new RegExp(`^[0-9a-f]{${ASSET_ID_HEX_DIGITS}}(?:${PICTURE_EXTENSIONS})$`)),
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

/** What a view of an editor page shows, as the book draws it: the map round half-cell node (hx, hy),
 *  the map round the first placed person of people group `group`, following him, or that person alone
 *  on a card. */
export const PageView = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('node'), hx: z.number().int(), hy: z.number().int() }),
  z.strictObject({ kind: z.literal('human'), group: GroupId }),
  z.strictObject({ kind: z.literal('figure'), group: GroupId }),
]);
export type PageView = z.infer<typeof PageView>;

/** The user icon that draws `view` in the book, a person's by the number of his people group among
 *  `groups`; null for a group that is no people group of the scope. */
export function viewIcon(
  view: PageView,
  groups: readonly Pick<Group, 'id' | 'kind' | 'number'>[],
): HypertextUserIcon | null {
  if (view.kind === 'node') return subjectIcon(view);
  const group = groups.find((each) => each.id === view.group && each.kind === 'people');
  return group === undefined ? null : subjectIcon({ kind: view.kind, id: group.number });
}

const PageBlock = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['title', 'body']),
    text: TextId,
    align: HypertextAlign.optional(),
    color: HypertextColor.optional(),
  }),
  /** The author's signature, and a line a speaker says, the speaker's name a text of its own: the book
   *  sets both its own way, so neither takes an alignment or a colour. */
  z.strictObject({ kind: z.literal('signature'), text: TextId }),
  z.strictObject({ kind: z.literal('speech'), speaker: TextId, text: TextId }),
  z.strictObject({ kind: z.literal('picture'), asset: AssetId }),
  /** One recording per language, in at least one. */
  z.strictObject({
    kind: z.literal('voice'),
    assets: languageRecord(AssetId).refine(holdsEntries, 'holds no language'),
  }),
  z.strictObject({ kind: z.literal('blank'), lines: z.number().int().min(1).max(MAX_BLANK_LINES) }),
  z.strictObject({ kind: z.literal('view'), shows: PageView }),
]);
export type PageBlock = z.infer<typeof PageBlock>;

/** A text a block of an editor page names, and the field of the block that names it. */
export interface BlockText {
  readonly field: 'speaker' | 'text';
  readonly id: TextId;
}

/** The texts block `block` of an editor page names, top down as the book shows them: a spoken line's
 *  speaker before its words. */
export function blockTexts(block: PageBlock): readonly BlockText[] {
  switch (block.kind) {
    case 'title':
    case 'body':
    case 'signature':
      return [{ field: 'text', id: block.text }];
    case 'speech':
      return [
        { field: 'speaker', id: block.speaker },
        { field: 'text', id: block.text },
      ];
    case 'picture':
    case 'voice':
    case 'blank':
    case 'view':
      return [];
  }
}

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
 *  `convertedPictureFile` of its asset. A page with no language stands for one a converted script
 *  names and its folder lacks. */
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
