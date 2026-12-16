import {
  AssetId,
  HypertextAlign,
  HypertextColor,
  type HypertextUserIcon,
  Int32,
  subjectIcon,
  UNDRAWN_ICON,
} from '@open-northland/data';
import { z } from 'zod';
import { ASSET_EXTENSIONS, PICTURE_TYPES, type PictureAsset } from '../assets.js';
import { boundedLists } from '../bounded.js';
import { holdsEntries, languageRecord } from '../canonical.js';
import { documentHeader } from '../header.js';
import { GroupId, idNumber, Label, MAX_LABEL_CHARS, PageId, TextId } from '../ids.js';
import type { Group } from '../script/document.js';
import { clipText, MAX_TEXT_CHARS } from './document.js';

/** The most empty lines one blank block of an editor page holds. */
export const MAX_BLANK_LINES = 20;
/** The most empty lines one blank block of a converted page holds; the shipped pages hold 29 at most. */
export const MAX_CONVERTED_BLANK_LINES = 32;

/** The file the mission book shows a picture asset by: its id with its type's extension. */
export function bookPictureFile(asset: Pick<PictureAsset, 'id' | 'type'>): string {
  return `${asset.id}${ASSET_EXTENSIONS[asset.type]}`;
}

/** The asset a picture file of the mission book names and the type its extension gives it. Throws for
 *  any other file, which no lowered page names. */
export function bookPictureAsset(file: string): Pick<PictureAsset, 'id' | 'type'> {
  const dot = file.lastIndexOf('.');
  const extension = file.slice(dot);
  const type = PICTURE_TYPES.find((each) => ASSET_EXTENSIONS[each] === extension);
  if (dot < 0 || type === undefined) throw new Error(`map format: ${file} names no picture asset`);
  return { id: file.slice(0, dot), type };
}

/** A half-cell node as the game reads it, on the map or off it. */
const node = { hx: Int32, hy: Int32 };

/** What a view of a page shows, as the book draws it: the map round half-cell node (hx, hy), the map
 *  round the first placed person of people group `group`, following him, or that person alone on a
 *  portrait card. */
export const PageView = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('node'), ...node }),
  z.strictObject({ kind: z.literal('person'), group: GroupId }),
  z.strictObject({ kind: z.literal('portrait'), group: GroupId }),
]);
export type PageView = z.infer<typeof PageView>;

/** A view of a converted page: a `PageView`, or `empty`, where the original page holds a picture its
 *  mission window draws nothing for, leaving the line empty. */
const ConvertedView = z.union([PageView, z.strictObject({ kind: z.literal('empty') })]);
export type ConvertedView = z.infer<typeof ConvertedView>;

/** The user icon that draws `view` in the book, a person's by the number of his people group among
 *  `groups`; null for a group that is no people group of the scope. */
export function viewIcon(
  view: ConvertedView,
  groups: readonly Pick<Group, 'id' | 'kind'>[],
): HypertextUserIcon | null {
  if (view.kind === 'node') return subjectIcon(view);
  if (view.kind === 'empty') return UNDRAWN_ICON;
  const group = groups.find((each) => each.id === view.group && each.kind === 'people');
  return group === undefined ? null : subjectIcon({ kind: view.kind, id: idNumber(group.id) });
}

/**
 * A block of a converted page, in the language whose list holds it, as the book reads it top down: a
 * paragraph of the words written there; empty lines; a picture; a recording the line plays, or none
 * where the original names one the map lacks, which still stops a view move read before it on the
 * same spread; a move of the game's view to a node or to the mean place of a group of people,
 * vehicles or buildings; a row of views.
 */
export const ConvertedBlock = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('paragraph'),
    style: z.enum(['title', 'body']),
    words: z.string().max(MAX_TEXT_CHARS),
    align: HypertextAlign.optional(),
    color: HypertextColor.optional(),
  }),
  z.strictObject({ kind: z.literal('blank'), lines: z.number().int().min(1).max(MAX_CONVERTED_BLANK_LINES) }),
  z.strictObject({ kind: z.literal('picture'), asset: AssetId }),
  z.strictObject({ kind: z.literal('voice'), asset: AssetId.optional() }),
  z.strictObject({ kind: z.literal('lookAt'), ...node }),
  z.strictObject({ kind: z.literal('lookAtGroup'), group: GroupId }),
  z.strictObject({
    kind: z.literal('views'),
    views: z.array(ConvertedView).min(1),
    align: HypertextAlign.optional(),
  }),
]);
export type ConvertedBlock = z.infer<typeof ConvertedBlock>;

export const PageBlock = z.discriminatedUnion('kind', [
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
  /** A film the reader may open, shown as its poster. */
  z.strictObject({ kind: z.literal('film'), asset: AssetId }),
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
    case 'film':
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

/** A page made in the editor: one layout, its texts translated in the texts document. */
const LayoutPage = z.strictObject({ ...pageName, layout: z.array(PageBlock) });

/** A converted page: its blocks in each language it is written in. A page with no language stands
 *  for one a converted script names and its folder lacks. */
const ConvertedPage = z.strictObject({ ...pageName, converted: languageRecord(z.array(ConvertedBlock)) });

/** The kinds of page by the key that holds their blocks, in the union's order. */
const PAGE_KEYS = ['layout', 'converted'] as const;

/** Why a page is refused: the first reason of the kind its key names, where a union would say only
 *  that the page is neither kind. */
function pageRefusal(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code !== 'invalid_union' || typeof issue.input !== 'object' || issue.input === null)
    return undefined;
  const { input } = issue;
  const kind = PAGE_KEYS.findIndex((key) => key in input);
  const [reason] = issue.errors[kind] ?? [];
  return reason === undefined ? undefined : `${reason.path.join('.')}: ${reason.message}`;
}

const Page = z.union([LayoutPage, ConvertedPage], { error: pageRefusal });
export type Page = z.infer<typeof Page>;

/** The briefing document's shape before `boundedLists` bounds its lists. */
export const BriefingShape = z.strictObject({
  header: documentHeader('briefing'),
  pages: z.array(Page),
});
export const BriefingDocument = boundedLists(BriefingShape);
export type BriefingDocument = z.infer<typeof BriefingDocument>;
