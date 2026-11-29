import {
  callbackClip,
  type HypertextAlign,
  type HypertextBlock,
  type HypertextColor,
  LANGUAGES,
  type Language,
} from '@open-northland/data';
import {
  type AssetId,
  convertedPictureFile,
  MAX_BLANK_LINES,
  type Page,
  type PageBlock,
  type PageId,
  type PictureAsset,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import type { CatalogueText, MapContent } from '../model/index.js';
import { type TextEdit, type TextStep, textStep } from './edit.js';
import { type ConvertedPage, withPage } from './pages.js';
import { BRIEFING_PARTS, newTextId, recordsSwap } from './records.js';
import { textUses } from './uses.js';

/** A converted page's blocks in one language. */
type Blocks = readonly HypertextBlock[];
type Voices = Readonly<Partial<Record<Language, AssetId>>>;
/** A converted page's recordings: per language, the asset each clip number plays. */
type PageClips = NonNullable<ConvertedPage['voices']>;

/** A block of a page: the scope and the page, and its place among the blocks the editor shows of the
 *  page, which for a converted page are those it holds in `lead`, the language the author reads it in. */
export interface BlockAt {
  readonly subMap: SubMapId | null;
  readonly page: PageId;
  readonly at: number;
  readonly lead: Language;
}

/** A block the author adds without a file: a heading, a paragraph or an empty line. */
export type NewBlock = 'title' | 'body' | 'blank';
export type BlockStyle = 'title' | 'body';

/** Whether two lists of blocks hold blocks of the same kinds in the same order. */
function sameKinds(a: Blocks | undefined, b: Blocks): boolean {
  return a !== undefined && a.length === b.length && a.every((block, at) => block.kind === b[at]?.kind);
}

/** The languages of converted page `page` whose blocks are of the same kinds in the same order as those
 *  it holds in `lead`, `lead` first; none where it lacks `lead`. An edit of its blocks writes them all. */
export function laidLike(page: ConvertedPage, lead: Language): Language[] {
  const blocks = page.converted[lead];
  if (blocks === undefined) return [];
  return [lead, ...LANGUAGES.filter((each) => each !== lead && sameKinds(page.converted[each], blocks))];
}

/** What an edit makes of the blocks of a page: of an editor page's layout, and of a converted page's
 *  blocks in each language laid out like its lead. Each hands back the same list to keep it, or null
 *  where the edit does not apply there. */
export interface Relay {
  readonly layout: (layout: readonly PageBlock[]) => readonly PageBlock[] | null;
  readonly converted: (blocks: Blocks, language: Language) => Blocks | null;
}

/** Whether a title paragraph at `at` of `blocks` stands before their first title, which the book
 *  reads as the page's title even without words, a later one only as a sub-heading. */
function precedesFirstTitle(blocks: Blocks, at: number): boolean {
  return blocks.findIndex((block) => block.kind === 'text' && block.style === 'title') >= at;
}

/** The clip numbers the voice callbacks of `blocks` play, in decimal as a page's `voices` keys them. */
function playedClips(blocks: Blocks): Set<string> {
  const played = new Set<string>();
  for (const block of blocks) {
    const clip = block.kind === 'callback' ? callbackClip(block.args) : null;
    if (clip !== null) played.add(String(clip));
  }
  return played;
}

/**
 * `page` holding `converted` as its blocks, without each clip a callback of a language played and none
 * plays there now; one table of recordings serves every page, so a clip none of its callbacks played
 * stays. A language left with no clip goes, and the recordings with their last language.
 */
function withConverted(page: ConvertedPage, converted: ConvertedPage['converted']): ConvertedPage {
  const { voices, ...rest } = page;
  if (voices === undefined) return { ...page, converted };
  const kept: PageClips = {};
  let dropped = false;
  for (const language of LANGUAGES) {
    const clips = voices[language];
    if (clips === undefined) continue;
    const before = page.converted[language] ?? [];
    const after = converted[language] ?? [];
    const played = playedClips(before);
    const playing = after === before ? played : playedClips(after);
    const left = Object.entries(clips).filter(([clip]) => !played.has(clip) || playing.has(clip));
    const whole = left.length === Object.keys(clips).length;
    dropped ||= !whole;
    if (left.length > 0) kept[language] = whole ? clips : Object.fromEntries(left);
  }
  if (!dropped) return { ...page, converted };
  return Object.keys(kept).length === 0 ? { ...rest, converted } : { ...rest, converted, voices: kept };
}

/** The page at `where`, or undefined without that scope or page. */
export function pageAt(map: MapContent, where: BlockAt): Page | undefined {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  return scope?.briefing.pages.find((each) => each.id === where.page);
}

/** The edit that writes the page at `where` as `relay` lays it out, with `records` written beside it;
 *  null without that page, or where the edit does not apply to it. */
export function relaid(
  map: MapContent,
  where: BlockAt,
  step: TextStep,
  relay: Relay,
  records: ReadonlyMap<TextId, RecordChange> = new Map(),
  params: CatalogueText['params'] = {},
): TextEdit | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const page = pageAt(map, where);
  if (scope === undefined || page === undefined) return null;
  let next: Page = page;
  if ('layout' in page) {
    const layout = relay.layout(page.layout);
    if (layout === null) return null;
    if (layout !== page.layout) next = { ...page, layout: [...layout] };
  } else {
    const languages = laidLike(page, where.lead);
    if (languages.length === 0) return null;
    const converted: Partial<Record<Language, HypertextBlock[]>> = { ...page.converted };
    let changed = false;
    for (const language of languages) {
      const held = page.converted[language] ?? [];
      const blocks = relay.converted(held, language);
      if (blocks === null) return null;
      if (blocks === held) continue;
      converted[language] = [...blocks];
      changed = true;
    }
    if (changed) next = withConverted(page, converted);
  }
  const { briefing, strings } = scope;
  const briefingNext = next === page ? briefing : withPage(briefing, page.id, next);
  return {
    step: textStep(step, params),
    subMap: where.subMap,
    swaps: [
      ...(records.size === 0 ? [] : [recordsSwap(where.subMap, strings, records)]),
      {
        document: 'briefing',
        subMap: where.subMap,
        base: briefing,
        next: briefingNext,
        parts: BRIEFING_PARTS,
      },
    ],
    clipped: false,
  };
}

/** `list` with `item` before place `at`, or at its end for its length; null past it. */
function inserted<Item>(list: readonly Item[], at: number, item: Item): Item[] | null {
  if (at < 0 || at > list.length) return null;
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** `list` with the item at `at` changed by `change`, which hands back the item to keep it and null
 *  where it does not apply; the same list for an item kept. */
function changedAt<Item>(
  list: readonly Item[],
  at: number,
  change: (item: Item) => Item | null,
): readonly Item[] | null {
  const held = list[at];
  if (held === undefined) return null;
  const next = change(held);
  if (next === null) return null;
  return next === held ? list : [...list.slice(0, at), next, ...list.slice(at + 1)];
}

/** `list` without the item at `at`; null where it holds none. */
function removedAt<Item>(list: readonly Item[], at: number): Item[] | null {
  if (list[at] === undefined) return null;
  return [...list.slice(0, at), ...list.slice(at + 1)];
}

/** Both kinds of page the same way, for an edit that reads no block's own fields. */
const either = (change: <Item>(list: readonly Item[]) => readonly Item[] | null): Relay => ({
  layout: change,
  converted: change,
});

/**
 * The map with a new block of kind `kind` before the block at `where`, or at the end of the page for
 * the page's length: an empty heading or paragraph, an editor page's a new empty text of its scope,
 * or one empty line. A converted page's language other than `lead` gets an empty paragraph for a
 * heading that would stand before its first title, so it keeps its title. Null without the page or
 * the place, and once the text ids ran out.
 */
export function addBlock(map: MapContent, where: BlockAt, kind: NewBlock): TextEdit | null {
  const page = pageAt(map, where);
  if (page === undefined) return null;
  if (kind === 'blank') {
    const blank = { kind: 'blank', lines: 1 } as const;
    return relaid(map, where, 'newBlock', {
      layout: (layout) => inserted<PageBlock>(layout, where.at, blank),
      converted: (blocks) => inserted<HypertextBlock>(blocks, where.at, blank),
    });
  }
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const text = 'layout' in page && scope !== undefined ? newTextId(scope.strings) : null;
  if ('layout' in page && text === null) return null;
  const records = new Map<TextId, RecordChange>(
    text === null ? [] : [[text, { before: undefined, after: {} }]],
  );
  return relaid(
    map,
    where,
    'newBlock',
    {
      layout: (layout) => (text === null ? null : inserted<PageBlock>(layout, where.at, { kind, text })),
      converted: (blocks, language) => {
        const untitles = kind === 'title' && language !== where.lead && precedesFirstTitle(blocks, where.at);
        return inserted<HypertextBlock>(blocks, where.at, {
          kind: 'text',
          style: untitles ? 'body' : kind,
          text: '',
        });
      },
    },
    records,
  );
}

/** The map with the block at `where` swapped with the one before it for `by` -1, after it for 1; null
 *  where it has none there. */
export function moveBlock(map: MapContent, where: BlockAt, by: -1 | 1): TextEdit | null {
  const to = where.at + by;
  return relaid(
    map,
    where,
    'moveBlock',
    either((list) => {
      const held = list[where.at];
      const other = list[to];
      if (held === undefined || other === undefined) return null;
      const next = [...list];
      next[to] = held;
      next[where.at] = other;
      return next;
    }),
  );
}

/** The text the heading or paragraph at `where` of an editor page names, where nothing else of its
 *  scope names it: no other block of any page, rule, seat, group or module. Null for another block
 *  and for a text named elsewhere too. */
export function textNamedOnlyByBlock(map: MapContent, where: BlockAt): TextId | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const page = pageAt(map, where);
  if (scope === undefined || page === undefined || !('layout' in page)) return null;
  const block = page.layout[where.at];
  if (block === undefined || (block.kind !== 'title' && block.kind !== 'body')) return null;
  // The uses list each block that names a text once, so a single use is this block's.
  return textUses(scope).get(block.text)?.length === 1 ? block.text : null;
}

/** The map without the block at `where`. A heading's or a paragraph's text that nothing else names
 *  goes with it while it holds no words; one with words stays, which the Texts stage lists as unused. */
export function removeBlock(map: MapContent, where: BlockAt): TextEdit | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const text = textNamedOnlyByBlock(map, where);
  const words = text === null ? undefined : scope?.strings.texts[text];
  const records = new Map<TextId, RecordChange>(
    text !== null && words !== undefined && Object.keys(words).length === 0
      ? [[text, { before: words, after: undefined }]]
      : [],
  );
  return relaid(
    map,
    where,
    'removeBlock',
    either((list) => removedAt(list, where.at)),
    records,
  );
}

/** A heading's or a paragraph's settings that an absent field leaves at the book's default. */
interface TextSettings {
  readonly align?: HypertextAlign | undefined;
  readonly color?: HypertextColor | undefined;
}

/** `block` with `key` set to `value`, or without it for null; `block` itself when that changes nothing. */
function withSet<Block extends TextSettings, Key extends keyof TextSettings>(
  block: Block,
  key: Key,
  value: Block[Key] | null,
): Block {
  if ((block[key] ?? null) === value) return block;
  const next = { ...block };
  if (value === null) delete next[key];
  else next[key] = value;
  return next;
}

type ConvertedText = Extract<HypertextBlock, { readonly kind: 'text' }>;

/** The text block at `where` as `change` makes it, on either kind of page; null for another block. A
 *  converted page's change reads the language and its blocks. */
function retexted(
  map: MapContent,
  where: BlockAt,
  step: TextStep,
  change: {
    readonly layout: (block: Extract<PageBlock, { readonly text: TextId }>) => PageBlock;
    readonly converted: (block: ConvertedText, language: Language, blocks: Blocks) => HypertextBlock;
  },
): TextEdit | null {
  return relaid(map, where, step, {
    layout: (layout) =>
      changedAt(layout, where.at, (block) =>
        block.kind === 'title' || block.kind === 'body' ? change.layout(block) : null,
      ),
    converted: (blocks, language) =>
      changedAt(blocks, where.at, (block) =>
        block.kind === 'text' ? change.converted(block, language, blocks) : null,
      ),
  });
}

/** The map with the heading or paragraph at `where` set as a heading or a paragraph, keeping its
 *  words, alignment and colour. A converted page's language other than `lead` keeps a paragraph
 *  without words that would stand as a heading before its first title, so it keeps its title. */
export function setBlockStyle(map: MapContent, where: BlockAt, style: BlockStyle): TextEdit | null {
  return retexted(map, where, 'blockStyle', {
    layout: (block) => (block.kind === style ? block : { ...block, kind: style }),
    converted: (block, language, blocks) => {
      const untitles =
        style === 'title' &&
        language !== where.lead &&
        block.text.trim() === '' &&
        precedesFirstTitle(blocks, where.at);
      return block.style === style || untitles ? block : { ...block, style };
    },
  });
}

/** The map with the heading or paragraph at `where` aligned `align`, or to the left for null. */
export function setBlockAlign(
  map: MapContent,
  where: BlockAt,
  align: HypertextAlign | null,
): TextEdit | null {
  return retexted(map, where, 'blockAlign', {
    layout: (block) => withSet(block, 'align', align),
    converted: (block) => withSet(block, 'align', align),
  });
}

/** The map with the heading or paragraph at `where` in book colour `color`, or in the book's ink for
 *  null. */
export function setBlockColor(
  map: MapContent,
  where: BlockAt,
  color: HypertextColor | null,
): TextEdit | null {
  return retexted(map, where, 'blockColor', {
    layout: (block) => withSet(block, 'color', color),
    converted: (block) => withSet(block, 'color', color),
  });
}

/** What a toolbar sets on headings and paragraphs: a part left out stays as each block holds it. */
export interface TextLook {
  readonly style?: BlockStyle;
  readonly align?: HypertextAlign | null;
  readonly color?: HypertextColor | null;
}

/**
 * The map with `look` set on each heading or paragraph among the blocks `rows` of the page at `where`,
 * as one step named after the first part `look` holds; other blocks stay. A converted page's language
 * other than `lead` keeps its title as {@link setBlockStyle} does.
 */
export function setTextLook(
  map: MapContent,
  where: Omit<BlockAt, 'at'>,
  rows: readonly number[],
  look: TextLook,
): TextEdit | null {
  const step =
    look.style !== undefined ? 'blockStyle' : look.align !== undefined ? 'blockAlign' : 'blockColor';
  const set = <Block extends TextSettings>(block: Block): Block => {
    const aligned = look.align === undefined ? block : withSet(block, 'align', look.align);
    return look.color === undefined ? aligned : withSet(aligned, 'color', look.color);
  };
  const { style } = look;
  return relaid(map, { ...where, at: 0 }, step, {
    layout: (layout) =>
      layout.map((block, at) => {
        if (!rows.includes(at) || (block.kind !== 'title' && block.kind !== 'body')) return block;
        return set(style === undefined || block.kind === style ? block : { ...block, kind: style });
      }),
    converted: (blocks, language) =>
      blocks.map((block, at) => {
        if (!rows.includes(at) || block.kind !== 'text') return block;
        const untitles =
          style === 'title' &&
          language !== where.lead &&
          block.text.trim() === '' &&
          precedesFirstTitle(blocks, at);
        return set(style === undefined || block.style === style || untitles ? block : { ...block, style });
      }),
  });
}

/** The map with the empty lines at `where` counting `lines`, held to the format's 1 to
 *  {@link MAX_BLANK_LINES}. */
export function setBlankLines(map: MapContent, where: BlockAt, lines: number): TextEdit | null {
  const held = Math.min(MAX_BLANK_LINES, Math.max(1, Math.round(lines)));
  const change = <Block extends PageBlock | HypertextBlock>(block: Block): Block | null =>
    block.kind !== 'blank' ? null : block.lines === held ? block : { ...block, lines: held };
  return relaid(map, where, 'blankLines', {
    layout: (layout) => changedAt(layout, where.at, change),
    converted: (blocks) => changedAt(blocks, where.at, change),
  });
}

/**
 * The map with picture `picture` in the picture block at `where`, the block gone for null; with `adds`,
 * a new picture block takes it before the block at `where`. The step names the picture `name`. Null
 * without the page or the block.
 */
export function setBlockPicture(
  map: MapContent,
  where: BlockAt,
  picture: PictureAsset | null,
  adds: boolean,
  name: string,
): TextEdit | null {
  const params = { name };
  const shown = (block: Blocks[number] | undefined): HypertextBlock | null =>
    picture === null
      ? null
      : block?.kind === 'picture' && block.file === convertedPictureFile(picture)
        ? block
        : {
            kind: 'picture',
            file: convertedPictureFile(picture),
            width: picture.width,
            height: picture.height,
          };
  if (adds) {
    const made = shown(undefined);
    if (picture === null || made === null) return null;
    return relaid(
      map,
      where,
      'pagePicture',
      {
        layout: (layout) => inserted<PageBlock>(layout, where.at, { kind: 'picture', asset: picture.id }),
        converted: (blocks) => inserted(blocks, where.at, made),
      },
      undefined,
      params,
    );
  }
  const relay: Relay = {
    layout: (layout) => {
      const held = layout[where.at];
      if (held?.kind !== 'picture') return null;
      if (picture === null) return removedAt(layout, where.at);
      return changedAt(layout, where.at, () =>
        held.asset === picture.id ? held : { kind: 'picture', asset: picture.id },
      );
    },
    converted: (blocks) => {
      const held = blocks[where.at];
      if (held?.kind !== 'picture') return null;
      const next = shown(held);
      return next === null ? removedAt(blocks, where.at) : changedAt(blocks, where.at, () => next);
    },
  };
  return relaid(map, where, 'pagePicture', relay, undefined, params);
}

/**
 * The map with recording `voice`, one of the map's recordings, playing in `language` from the voice
 * block of the editor page at `where`, or no recording there for null: a block left with none goes,
 * since a voice block plays in at least one language. With `adds`, a new voice block takes it before
 * the block at `where`. Null for a converted page, whose recordings the editor does not set.
 */
export function setBlockVoice(
  map: MapContent,
  where: BlockAt,
  language: Language,
  voice: AssetId | null,
  adds: boolean,
  name: string,
): TextEdit | null {
  const layout = (blocks: readonly PageBlock[]): readonly PageBlock[] | null => {
    if (adds)
      return voice === null
        ? null
        : inserted<PageBlock>(blocks, where.at, { kind: 'voice', assets: { [language]: voice } });
    const held = blocks[where.at];
    if (held?.kind !== 'voice') return null;
    const assets = withVoice(held.assets, language, voice);
    if (assets === held.assets) return blocks;
    return Object.keys(assets).length === 0
      ? removedAt(blocks, where.at)
      : changedAt(blocks, where.at, () => ({ kind: 'voice', assets }));
  };
  return relaid(map, where, 'pageVoice', { layout, converted: () => null }, undefined, { name });
}

/** `voices` with `voice` in `language`, the languages in registry order, or without it for null;
 *  `voices` itself when that changes nothing. */
function withVoice(voices: Voices, language: Language, voice: AssetId | null): Voices {
  if ((voices[language] ?? null) === voice) return voices;
  const next: Partial<Record<Language, AssetId>> = {};
  for (const each of LANGUAGES) {
    const kept = each === language ? voice : voices[each];
    if (kept !== undefined && kept !== null) next[each] = kept;
  }
  return next;
}
