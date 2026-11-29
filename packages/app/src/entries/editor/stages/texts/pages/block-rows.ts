import { callbackClip, LANGUAGES, type Language, textReadingOrder } from '@open-northland/data';
import {
  type AssetId,
  convertedPictureAsset,
  type Page,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import type { MapContent } from '@open-northland/editor/model';
import { type ConvertedPage, laidLike, type MapTexts, type TextWords } from '@open-northland/editor/texts';
import { userIconSubject } from '../../../../../hud/dom/mission-book/user-icons.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { hasHiddenCharacters } from '../../../shell/map-text.js';
import type { PairView } from '../field-pair.js';
import type { PageFiles } from '../files/panel.js';
import type { PageFileUse, PageSlotPlace } from '../files/session.js';
import { placeKey } from '../rows.js';
import type { StaleMarks } from '../stale.js';
import type { AddedBlock } from './block-adder.js';
import type { BlockListView, BlockRow, BlockView } from './block-list.js';
import { type ConvertedMark, convertedView, type ParagraphCell } from './converted.js';
import type { PageRow } from './rows.js';

type TextsWords = EditorMessages['texts'];

/** What a „+” of an editor page adds, and of a converted page, which plays no recording the editor sets. */
const LAYOUT_ADDS: readonly AddedBlock[] = ['title', 'body', 'picture', 'blank', 'voice'];
const CONVERTED_ADDS: readonly AddedBlock[] = ['title', 'body', 'picture', 'blank'];

/** A picture or a recording a „+” added, waiting for its file before the block at `at`. */
export interface PendingBlock {
  /** The page it waits on. */
  readonly page: string;
  readonly at: number;
  readonly kind: 'picture' | 'voice';
}

/** The key of the block row that waits for its file. */
export const PENDING_KEY = 'pending';

/** What a block row writes to. */
export type BlockTarget =
  /** A heading or a paragraph of an editor page, its words in record `text`. */
  | { readonly kind: 'record'; readonly at: number; readonly text: TextId }
  /** A paragraph of a converted page: its block in each shown language that holds it; `at` is null
   *  for a paragraph only the second language holds. */
  | {
      readonly kind: 'converted';
      readonly at: number | null;
      readonly cells: Readonly<Partial<Record<Language, number>>>;
    }
  /** A picture or a voice block, or one waiting for its file. */
  | { readonly kind: 'file'; readonly at: number; readonly adds: boolean }
  | { readonly kind: 'block'; readonly at: number };

/** The open page's blocks as its list shows them, and what each row writes to. */
export interface PageBlocks {
  readonly view: BlockListView;
  readonly targets: ReadonlyMap<string, BlockTarget>;
  /** The language the page's blocks are read in: the required one for an editor page, for a
   *  converted one the first shown language it holds, or null for one that holds neither. */
  readonly lead: Language | null;
}

export interface BlockRowsDeps {
  readonly words: TextsWords;
  readonly names: Readonly<Record<Language, string>>;
  readonly model: MapContent;
  readonly texts: MapTexts;
  readonly stale: StaleMarks;
  readonly files: PageFiles;
  readonly localeTag: string;
  readonly required: Language;
  readonly beside: Language | null;
}

/** Where a slot of block `at` of `row` uploads into, read in `lead`. */
export function slotPlace(
  row: PageRow,
  lead: Language,
  at: number,
  adds: boolean,
  language: Language | null,
): PageSlotPlace {
  return { kind: 'page', subMap: row.subMap, page: row.id, at, lead, adds, language };
}

/** A heading's or a paragraph's caption: its kind, numbered among its kind on the page. */
function captionOf(words: TextsWords, style: 'title' | 'body', number: number): string {
  const blocks = words.pages.blocks;
  if (style === 'body') return formatMessage(blocks.paragraph, { number });
  return number === 1 ? blocks.heading : formatMessage(blocks.headingNumbered, { number });
}

/** The blocks of `row` as the list shows them in the required language and the second one, with the
 *  block `pending` waits before. */
export function pageBlocks(row: PageRow, deps: BlockRowsDeps, pending: PendingBlock | null): PageBlocks {
  const waits = pending !== null && pending.page === row.key ? pending : null;
  return 'layout' in row.page ? layoutBlocks(row, deps, waits) : convertedBlocks(row, row.page, deps, waits);
}

/** The pending block's row, its slots uploading into its place. */
function pendingRow(
  row: PageRow,
  deps: BlockRowsDeps,
  lead: Language,
  pending: PendingBlock,
  shown: readonly Language[],
): BlockRow {
  const place = (language: Language | null) => slotPlace(row, lead, pending.at, true, language);
  const view: BlockView =
    pending.kind === 'picture'
      ? { kind: 'picture', slot: deps.files.view(null, place(null)) }
      : {
          kind: 'voice',
          slots: shown.map((language) => ({ language, slot: deps.files.view(null, place(language)) })),
        };
  return { key: PENDING_KEY, at: pending.at, pending: true, view };
}

function layoutBlocks(row: PageRow, deps: BlockRowsDeps, pending: PendingBlock | null): PageBlocks {
  const { required, beside, words } = deps;
  const layout = 'layout' in row.page ? row.page.layout : [];
  const shown = [required, ...(beside === null ? [] : [beside])];
  const rows: BlockRow[] = [];
  const targets = new Map<string, BlockTarget>();
  const seen = { title: 0, body: 0, picture: 0, voice: 0, blank: 0 };
  const texts = new Map<TextId, number>();
  for (const [at, block] of layout.entries()) {
    if (pending?.at === at) rows.push(pendingRow(row, deps, required, pending, shown));
    const place = (language: Language | null) => slotPlace(row, required, at, false, language);
    const ordinal = ++seen[block.kind];
    switch (block.kind) {
      case 'title':
      case 'body': {
        // A hand-made page may name one text twice: each block keeps its own row.
        const repeat = (texts.get(block.text) ?? 0) + 1;
        texts.set(block.text, repeat);
        const key = `text/${block.text}/${repeat}`;
        const pages = words.pages;
        rows.push({
          key,
          at,
          pending: false,
          view: {
            kind: 'text',
            caption: captionOf(words, block.kind, ordinal),
            style: block.kind,
            align: block.align ?? null,
            color: block.color ?? null,
            pair: pairView(deps, row.subMap, block.text),
            settable: true,
            empty: {
              required: block.kind === 'title' ? pages.blocks.headingPlaceholder : pages.bodyPlaceholder,
              beside: words.map.untranslated,
            },
          },
        });
        targets.set(key, { kind: 'record', at, text: block.text });
        break;
      }
      case 'picture': {
        const key = `picture/${ordinal}`;
        rows.push({
          key,
          at,
          pending: false,
          view: { kind: 'picture', slot: deps.files.view(block.asset, place(null)) },
        });
        targets.set(key, { kind: 'file', at, adds: false });
        break;
      }
      case 'voice': {
        const key = `voice/${ordinal}`;
        const slots = shown.map((language) => ({
          language,
          slot: deps.files.view(block.assets[language] ?? null, place(language)),
        }));
        rows.push({ key, at, pending: false, view: { kind: 'voice', slots } });
        targets.set(key, { kind: 'file', at, adds: false });
        break;
      }
      case 'blank': {
        const key = `blank/${ordinal}`;
        rows.push({ key, at, pending: false, view: { kind: 'blank', lines: block.lines } });
        targets.set(key, { kind: 'block', at });
        break;
      }
    }
  }
  if (pending !== null && pending.at >= layout.length)
    rows.push(pendingRow(row, deps, required, { ...pending, at: layout.length }, shown));
  if (pending !== null)
    targets.set(PENDING_KEY, { kind: 'file', at: Math.min(pending.at, layout.length), adds: true });
  return {
    view: { rows, length: layout.length, adds: LAYOUT_ADDS, notes: [], absent: [] },
    targets,
    lead: required,
  };
}

/** A text of the map in the required language and the second one, as its pair shows it. */
function pairView(deps: BlockRowsDeps, subMap: SubMapId | null, text: TextId): PairView {
  const { required, beside, words, names } = deps;
  const held: TextWords = deps.texts.entryOf({ kind: 'record', subMap, text })?.words ?? {};
  const key = placeKey({ kind: 'record', subMap, text });
  const table = words.table;
  const stale =
    beside !== null && held[beside] !== undefined && deps.stale.isStale(key, beside, held[required])
      ? { text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[required] }) }
      : null;
  const hidden = [required, beside].some(
    (each) => each !== null && hasHiddenCharacters(held[each] ?? '', { lineBreaks: true }),
  );
  return { required, beside, words: held, stale, hidden };
}

/** What a block of a converted page the editor does not change says: its kind and what it does. */
function fixedView(deps: BlockRowsDeps, page: ConvertedPage, mark: ConvertedMark): BlockView {
  const { marks, blocks } = deps.words.pages;
  const fixed = (text: string, file: AssetId | null = null): BlockView => ({
    kind: 'fixed',
    caption: blocks.fixed[mark.kind],
    text,
    file,
  });
  switch (mark.kind) {
    case 'view': {
      // Each view by what it shows; one of a kind the book draws nothing for reads plainly.
      const shown = mark.icons.map((icon) => {
        const subject = userIconSubject(icon);
        if (subject === null) return marks.view;
        if (subject.kind === 'node') return formatMessage(marks.viewNode, { x: subject.hx, y: subject.hy });
        return formatMessage(subject.kind === 'human' ? marks.viewHuman : marks.viewFigure, {
          id: subject.id,
        });
      });
      return fixed(shown.join(marks.viewsJoiner));
    }
    case 'voice': {
      const asset = page.voices?.[mark.language]?.[String(mark.clip)];
      const name = asset === undefined ? null : deps.files.name(asset);
      return name === null || asset === undefined
        ? fixed(marks.voiceNone)
        : fixed(formatMessage(marks.voice, { name }), asset);
    }
    case 'move': {
      const { target } = mark;
      return fixed(
        target.kind === 'node'
          ? formatMessage(marks.moveNode, { x: target.hx, y: target.hy })
          : formatMessage(marks.moveGroup[target.group], { id: target.id }),
      );
    }
    case 'other':
      return fixed(marks.other);
  }
}

function convertedBlocks(
  row: PageRow,
  page: ConvertedPage,
  deps: BlockRowsDeps,
  pending: PendingBlock | null,
): PageBlocks {
  const { words, names } = deps;
  const own = words.pages;
  const view = convertedView(page, deps.required, deps.beside);
  const [lead, other] = view.languages;
  const absent = view.absent.map((language) => ({
    language,
    from: textReadingOrder(language).find((each) => (page.converted[each]?.length ?? 0) > 0) ?? null,
  }));
  if (lead === undefined) {
    return { view: { rows: [], length: 0, adds: [], notes: [], absent }, targets: new Map(), lead: null };
  }
  const length = page.converted[lead]?.length ?? 0;
  const rows: BlockRow[] = [];
  const targets = new Map<string, BlockTarget>();
  const pair = (cells: readonly ParagraphCell[], gap: PairView['gap']): PairView => ({
    required: lead,
    beside: other ?? null,
    words: Object.fromEntries(cells.map((cell) => [cell.language, cell.text])),
    stale: null,
    hidden: cells.some((cell) => hasHiddenCharacters(cell.text, { lineBreaks: true })),
    ...(gap === undefined ? {} : { gap }),
  });
  const empty = { required: own.paragraphEmpty, beside: own.paragraphEmpty };
  const only = (language: Language, missing: Language) =>
    formatMessage(own.paragraphOnly, {
      inLanguage: words.inLanguage[language],
      inOther: words.inLanguage[missing],
    });
  for (const each of view.rows) {
    if (each.kind !== 'alone' && pending?.at === each.at) rows.push(pendingRow(row, deps, lead, pending, []));
    switch (each.kind) {
      case 'paragraph': {
        const [cell, beside] = each.cells;
        const key = `paragraph/${each.at}`;
        const gap =
          other !== undefined && beside === undefined
            ? { side: 1 as const, note: only(lead, other) }
            : undefined;
        rows.push({
          key,
          at: each.at,
          pending: false,
          view: {
            kind: 'text',
            caption: captionOf(words, cell.style, cell.number),
            style: cell.style,
            align: cell.align,
            color: cell.color,
            pair: pair(each.cells, gap),
            settable: true,
            empty,
          },
        });
        const cells: Partial<Record<Language, number>> = { [lead]: each.at };
        if (beside !== undefined) cells[beside.language] = beside.block;
        targets.set(key, { kind: 'converted', at: each.at, cells });
        break;
      }
      case 'alone': {
        const { cell } = each;
        const key = `alone/${cell.language}/${cell.block}`;
        const caption = formatMessage(own.paragraphAlone, {
          caption: captionOf(words, cell.style, cell.number),
          inLanguage: words.inLanguage[cell.language],
        });
        rows.push({
          key,
          at: null,
          pending: false,
          view: {
            kind: 'text',
            caption,
            style: cell.style,
            align: null,
            color: null,
            pair: pair([cell], { side: 0, note: only(cell.language, lead) }),
            settable: false,
            empty,
          },
        });
        targets.set(key, { kind: 'converted', at: null, cells: { [cell.language]: cell.block } });
        break;
      }
      case 'blank': {
        const key = `blank/${each.at}`;
        rows.push({ key, at: each.at, pending: false, view: { kind: 'blank', lines: each.lines } });
        targets.set(key, { kind: 'block', at: each.at });
        break;
      }
      case 'picture': {
        const key = `picture/${each.at}`;
        const place = slotPlace(row, lead, each.at, false, null);
        rows.push({
          key,
          at: each.at,
          pending: false,
          view: { kind: 'picture', slot: deps.files.view(each.asset, place) },
        });
        targets.set(key, { kind: 'file', at: each.at, adds: false });
        break;
      }
      case 'mark': {
        const key = `fixed/${each.at}`;
        rows.push({ key, at: each.at, pending: false, view: fixedView(deps, page, each.mark) });
        targets.set(key, { kind: 'block', at: each.at });
        break;
      }
    }
  }
  if (pending !== null && pending.at >= length)
    rows.push(pendingRow(row, deps, lead, { ...pending, at: length }, []));
  if (pending !== null)
    targets.set(PENDING_KEY, { kind: 'file', at: Math.min(pending.at, length), adds: true });
  // A language laid out otherwise keeps its blocks as they are when the author adds, moves or removes one.
  const laid = new Set(laidLike(page, lead));
  const otherwise = LANGUAGES.filter(
    (language) => page.converted[language] !== undefined && !laid.has(language),
  );
  const notes =
    otherwise.length === 0
      ? []
      : [
          formatMessage(own.blocks.laidOtherwise, {
            languages: new Intl.ListFormat(deps.localeTag, { type: 'conjunction' }).format(
              otherwise.map((language) => names[language]),
            ),
          }),
        ];
  return { view: { rows, length, adds: CONVERTED_ADDS, notes, absent }, targets, lead };
}

/** The place of the first block of `page` that shows or plays `use`'s file: among an editor page's
 *  blocks, or among a converted page's blocks in `lead`, where a recording is the callback that plays
 *  its clip; null where none does. */
export function fileBlockAt(page: Page, use: PageFileUse, lead: Language | null): number | null {
  if ('layout' in page) {
    const at = page.layout.findIndex((block) =>
      use.language === null
        ? block.kind === 'picture' && block.asset === use.asset
        : block.kind === 'voice' && block.assets[use.language] === use.asset,
    );
    return at < 0 ? null : at;
  }
  const blocks = lead === null ? [] : (page.converted[lead] ?? []);
  const clips = Object.entries(use.language === null ? {} : (page.voices?.[use.language] ?? {}));
  const clip = clips.find(([, asset]) => asset === use.asset)?.[0];
  const at = blocks.findIndex((block) =>
    block.kind === 'picture'
      ? use.language === null && convertedPictureAsset(block.file).id === use.asset
      : block.kind === 'callback' && clip !== undefined && callbackClip(block.args) === Number(clip),
  );
  return at < 0 ? null : at;
}
