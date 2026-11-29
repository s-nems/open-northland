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
  type BlockText,
  blockTexts,
  convertedPictureFile,
  type Page,
  type PageBlock,
  type PageId,
  type PictureAsset,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import { type CatalogueText, freeId, type MapContent } from '../model/index.js';
import { type TextEdit, type TextStep, textStep } from './edit.js';
import { type ConvertedPage, withPage } from './pages.js';
import { BRIEFING_PARTS, recordsSwap } from './records.js';
import { isTextBlock, type TextBlock, textUses } from './uses.js';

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

/** What a heading or a paragraph is: an editor page states each, a converted page's paragraph is a
 *  `title` or a `body`. */
export type BlockStyle = TextBlock['kind'];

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
export function inserted<Item>(list: readonly Item[], at: number, item: Item): Item[] | null {
  if (at < 0 || at > list.length) return null;
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** `list` with the item at `at` changed by `change`, which hands back the item to keep it and null
 *  where it does not apply; the same list for an item kept. */
export function changedAt<Item>(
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
export function removedAt<Item>(list: readonly Item[], at: number): Item[] | null {
  if (list[at] === undefined) return null;
  return [...list.slice(0, at), ...list.slice(at + 1)];
}

/** The text the block at `where` of an editor page names in `field`, its words or a spoken line's
 *  speaker, where nothing else of its scope names it: no other block or field of any page, rule, seat,
 *  group or module. Null for a block without that field and for a text named elsewhere too. */
export function textNamedOnlyByBlock(
  map: MapContent,
  where: BlockAt,
  field: BlockText['field'] = 'text',
): TextId | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const page = pageAt(map, where);
  if (scope === undefined || page === undefined || !('layout' in page)) return null;
  const block = page.layout[where.at];
  const named = block === undefined ? undefined : blockTexts(block).find((each) => each.field === field);
  if (named === undefined) return null;
  // The uses list each field that names a text once, so a single use is this one's.
  return textUses(scope).get(named.id)?.length === 1 ? named.id : null;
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

/** What a toolbar sets on headings and paragraphs: a part left out stays as each block holds it. */
export interface TextLook {
  readonly style?: BlockStyle;
  readonly align?: HypertextAlign | null;
  readonly color?: HypertextColor | null;
}

/**
 * The map with `look` set on each heading or paragraph among the blocks `rows` of the page at `where`,
 * as one step named after the first part `look` holds; other blocks stay. A signature and a spoken
 * line take no alignment or colour: the book sets them its own way. An editor page's block made a
 * spoken line names a new text for its speaker, empty; one that stops being one drops its speaker's
 * text where nothing else names it and it holds no words. A converted page's paragraph takes a
 * signature's or a spoken line's style as a `body`, its words telling the book the rest; its language
 * other than `lead` keeps a paragraph without words that would stand as a heading before its first
 * title, so it keeps its title. Null once the text ids ran out.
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
  /** `list` with each item as `change` makes it; `list` itself when every item stays. */
  const each = <Item>(list: readonly Item[], change: (item: Item, at: number) => Item): readonly Item[] => {
    const next = list.map(change);
    return next.every((item, at) => item === list[at]) ? list : next;
  };
  const texts = (where.subMap === null ? map.main : map.subMaps.get(where.subMap))?.strings.texts ?? {};
  const taken = Object.keys(texts);
  const records = new Map<TextId, RecordChange>();
  /** `block`, the block at `at`, as a block of kind `kind`; null once the text ids ran out. */
  const restyled = (block: TextBlock, at: number, kind: BlockStyle): TextBlock | null => {
    if (block.kind === kind) return block;
    const speaker = textNamedOnlyByBlock(map, { ...where, at }, 'speaker');
    if (speaker !== null && Object.keys(texts[speaker] ?? {}).length === 0)
      records.set(speaker, { before: texts[speaker], after: undefined });
    switch (kind) {
      case 'title':
      case 'body':
        return block.kind === 'title' || block.kind === 'body'
          ? { ...block, kind }
          : { kind, text: block.text };
      case 'signature':
        return { kind, text: block.text };
      case 'speech': {
        const named = freeId('t', taken);
        if (named === null) return null;
        taken.push(named);
        records.set(named, { before: undefined, after: {} });
        return { kind, speaker: named, text: block.text };
      }
    }
  };
  const paragraphStyle = style === 'signature' || style === 'speech' ? 'body' : style;
  const relay: Relay = {
    layout: (layout) => {
      let ranOut = false;
      const next = each(layout, (block, at) => {
        if (!rows.includes(at) || !isTextBlock(block)) return block;
        const made = restyled(block, at, style ?? block.kind);
        if (made === null) ranOut = true;
        if (made === null || (made.kind !== 'title' && made.kind !== 'body')) return made ?? block;
        return set(made);
      });
      return ranOut ? null : next;
    },
    converted: (blocks, language) =>
      each(blocks, (block, at) => {
        if (!rows.includes(at) || block.kind !== 'text') return block;
        const untitles =
          paragraphStyle === 'title' &&
          language !== where.lead &&
          block.text.trim() === '' &&
          precedesFirstTitle(blocks, at);
        const kept = paragraphStyle === undefined || block.style === paragraphStyle || untitles;
        return set(kept ? block : { ...block, style: paragraphStyle });
      }),
  };
  return relaid(map, { ...where, at: 0 }, step, relay, records);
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
