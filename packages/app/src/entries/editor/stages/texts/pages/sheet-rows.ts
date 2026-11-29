import {
  callbackClip,
  type HypertextAlign,
  type HypertextColor,
  LANGUAGES,
  type Language,
  textReadingOrder,
} from '@open-northland/data';
import {
  type AssetId,
  type BookBlock,
  convertedPictureAsset,
  convertedPictureFile,
  isPictureAsset,
  type Page,
  type ParagraphRole,
  type TextId,
} from '@open-northland/data/map-format';
import type { MapContent } from '@open-northland/editor/model';
import { type ConvertedPage, laidLike, type MapTexts } from '@open-northland/editor/texts';
import { userIconSubject } from '../../../../../hud/dom/mission-book/user-icons.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PageFiles } from '../files/panel.js';
import type { PageFileUse, PageSlotPlace } from '../files/session.js';
import type { FileSlotView } from '../files/slot.js';
import { placeKey } from '../rows.js';
import type { StaleMarks } from '../stale.js';
import type { AbsentLanguage } from './absent-lines.js';
import { type ConvertedMark, convertedView, type ParagraphCell } from './converted.js';
import type { PageRow } from './rows.js';
import type { CellMode } from './sheet-cell.js';

type TextsWords = EditorMessages['texts'];

/** A picture or a recording the toolbar added, waiting for its file before the block at `at`. */
export interface PendingObject {
  /** The page it waits on. */
  readonly page: string;
  readonly at: number;
  readonly kind: 'picture' | 'voice';
}

/** The key of the row that waits for its file. */
export const PENDING_KEY = 'pending';

/** What a row of the sheet writes to. */
export type RowTarget =
  /** A heading or a paragraph of an editor page, its words in record `text`, a spoken line's speaker
   *  in record `speaker`. */
  | { readonly kind: 'record'; readonly at: number; readonly text: TextId; readonly speaker: TextId | null }
  /** A paragraph of a converted page: its block in each shown language that holds it; `at` is null
   *  for a paragraph only the second language holds. */
  | {
      readonly kind: 'converted';
      readonly at: number | null;
      readonly cells: Readonly<Partial<Record<Language, number>>>;
    }
  /** A picture or a recording, or one waiting for its file. */
  | { readonly kind: 'file'; readonly at: number; readonly adds: boolean }
  | { readonly kind: 'block'; readonly at: number };

/** The words of a paragraph in one sheet. */
export interface SheetCell {
  readonly language: Language;
  readonly text: string;
  /** The translation may lag behind the base text: what its mark says. */
  readonly stale: { readonly text: string; readonly tip: string } | null;
}

/** A heading or a paragraph of the sheet. */
export interface SheetText {
  readonly kind: 'text';
  readonly style: 'title' | 'body';
  /** How an editor page states the row, its cells holding the words as that mode does; null on a
   *  converted page, whose words tell the book. */
  readonly stated: CellMode | null;
  readonly align: HypertextAlign | null;
  readonly color: HypertextColor | null;
  /** The book page the paragraph links, which a converted page alone holds. */
  readonly link: string | null;
  /** Its words on the base sheet, null for a paragraph only the second language holds. */
  readonly base: SheetCell | null;
  /** Its words on the second sheet, null where that sheet holds no such paragraph. */
  readonly beside: SheetCell | null;
  /** The speaker's name of a spoken line an editor page states, on the base sheet and on the second
   *  one; null for any other row. */
  readonly speaker: { readonly base: string; readonly beside: string | null } | null;
}

/** A recording of the sheet in one shown language. */
export interface SheetVoiceSlot {
  readonly language: Language;
  readonly slot: FileSlotView;
  /** The recording's name among the map's files, null without one. */
  readonly name: string | null;
}

/** What an author cannot type and the sheet sets as a thing on a line of its own. */
export type SheetObject =
  | {
      readonly kind: 'picture';
      /** The picture's own size in px, null while it waits for its file. */
      readonly size: { readonly width: number; readonly height: number } | null;
      readonly slot: FileSlotView;
    }
  | { readonly kind: 'voice'; readonly slots: readonly SheetVoiceSlot[] }
  /** A block of a converted page the editor moves and removes and does not change. */
  | {
      readonly kind: 'chip';
      readonly mark: ConvertedMark['kind'];
      readonly label: string;
      /** What it does for the player and how an author's own page does the same. */
      readonly explain: string;
      /** The map's file it plays, which its link opens in „Pliki”. */
      readonly file: AssetId | null;
      /** The nodes of the page's map it shows or moves the view to. */
      readonly nodes: readonly { readonly hx: number; readonly hy: number }[];
    };

interface RowHead {
  /** Which row it is, kept across draws so a redraw keeps the keyboard in it. */
  readonly key: string;
  /** Its block's place among the page's blocks; null for a paragraph only the second language holds. */
  readonly at: number | null;
  /** The empty lines the page holds before it. */
  readonly gap: number;
  /** A picture or a recording waiting for its file. */
  readonly pending: boolean;
  /** The block the book reads the row as on the base sheet; null for one it draws nothing for. A text
   *  row's holds the words the map stores. */
  readonly block: BookBlock | null;
}

export type SheetRow = RowHead & (SheetText | SheetObject);
/** A row before the empty lines read above it are counted. */
type Ungapped = Omit<RowHead, 'gap'> & (SheetText | SheetObject);

export interface SheetView {
  readonly rows: readonly SheetRow[];
  /** How many blocks the page holds: a row added at the end takes that place. */
  readonly length: number;
  /** The author adds, moves and styles rows; false for a page no shown language holds. */
  readonly editable: boolean;
  /** The page is one the editor made, which takes recordings and translations of each paragraph. */
  readonly made: boolean;
  /** The language of the base sheet and of the second one, null where none stands. */
  readonly languages: { readonly base: Language | null; readonly beside: Language | null };
  /** One calm line over the sheet, null for none. */
  readonly note: string | null;
  readonly absent: readonly AbsentLanguage[];
}

/** The open page as its sheet shows it, and what each row writes to. */
export interface PageSheet {
  readonly view: SheetView;
  readonly targets: ReadonlyMap<string, RowTarget>;
  /** The language the page's blocks are read in: the required one for an editor page, for a
   *  converted one the first shown language it holds, or null for one that holds neither. */
  readonly lead: Language | null;
}

export interface SheetRowsDeps {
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

/** The rows of `row`'s page as the sheet shows them in the required language and the second one,
 *  with the object `pending` waits before. */
export function pageSheet(row: PageRow, deps: SheetRowsDeps, pending: PendingObject | null): PageSheet {
  const waits = pending !== null && pending.page === row.key ? pending : null;
  return 'layout' in row.page ? layoutSheet(row, deps, waits) : convertedSheet(row, row.page, deps, waits);
}

/** Collects rows top down, each taking the empty lines read since the last. */
function rowList() {
  const rows: SheetRow[] = [];
  let gap = 0;
  return {
    rows,
    blank(lines: number): void {
      gap += lines;
    },
    push(row: Ungapped): void {
      rows.push({ ...row, gap });
      gap = 0;
    },
  };
}

function voiceSlot(deps: SheetRowsDeps, language: Language, asset: AssetId | null, place: PageSlotPlace) {
  return {
    language,
    slot: deps.files.view(asset, place),
    name: asset === null ? null : deps.files.name(asset),
  };
}

/** The pending object's row, its slots uploading into its place. */
function pendingRow(
  row: PageRow,
  deps: SheetRowsDeps,
  lead: Language,
  pending: PendingObject,
  shown: readonly Language[],
): Ungapped {
  const place = (language: Language | null) => slotPlace(row, lead, pending.at, true, language);
  const base = { key: PENDING_KEY, at: pending.at, pending: true, block: null };
  return pending.kind === 'picture'
    ? { ...base, kind: 'picture', size: null, slot: deps.files.view(null, place(null)) }
    : {
        ...base,
        kind: 'voice',
        slots: shown.map((language) => voiceSlot(deps, language, null, place(language))),
      };
}

/** A picture's row: the picture the map lists under `asset`, drawn by the size the map holds. */
function pictureRow(
  deps: SheetRowsDeps,
  key: string,
  at: number,
  asset: AssetId,
  place: PageSlotPlace,
): Ungapped {
  const listed = deps.model.meta.assets.find((each) => each.id === asset);
  const picture = listed !== undefined && isPictureAsset(listed) ? listed : null;
  return {
    key,
    at,
    pending: false,
    kind: 'picture',
    size: picture === null ? null : { width: picture.width, height: picture.height },
    slot: deps.files.view(asset, place),
    block:
      picture === null
        ? null
        : {
            kind: 'picture',
            file: convertedPictureFile(picture),
            width: picture.width,
            height: picture.height,
          },
  };
}

function layoutSheet(row: PageRow, deps: SheetRowsDeps, pending: PendingObject | null): PageSheet {
  const { required, beside, words, names } = deps;
  const layout = 'layout' in row.page ? row.page.layout : [];
  const shown = [required, ...(beside === null ? [] : [beside])];
  const list = rowList();
  const targets = new Map<string, RowTarget>();
  const seen = { picture: 0, voice: 0 };
  const texts = new Map<TextId, number>();
  const table = words.table;
  for (const [at, block] of layout.entries()) {
    if (pending?.at === at) list.push(pendingRow(row, deps, required, pending, shown));
    const place = (language: Language | null) => slotPlace(row, required, at, false, language);
    switch (block.kind) {
      case 'title':
      case 'body':
      case 'signature':
      case 'speech': {
        // A hand-made page may name one text twice: each block keeps its own row.
        const repeat = (texts.get(block.text) ?? 0) + 1;
        texts.set(block.text, repeat);
        const key = `text/${block.text}/${repeat}`;
        const wordsOf = (text: TextId) =>
          deps.texts.entryOf({ kind: 'record', subMap: row.subMap, text })?.words ?? {};
        const held = wordsOf(block.text);
        const named = block.kind === 'speech' ? wordsOf(block.speaker) : null;
        const stale =
          beside !== null &&
          held[beside] !== undefined &&
          deps.stale.isStale(
            placeKey({ kind: 'record', subMap: row.subMap, text: block.text }),
            beside,
            held[required],
          )
            ? { text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[required] }) }
            : null;
        const text = held[required] ?? '';
        const style = block.kind === 'title' ? 'title' : 'body';
        const { align, color } = block.kind === 'title' || block.kind === 'body' ? block : {};
        const who = named?.[required] ?? '';
        // The book reads a title by its style, and anything else by the role the page states.
        const role: ParagraphRole | null =
          block.kind === 'title'
            ? null
            : block.kind === 'speech'
              ? { role: 'speech', speaker: who }
              : { role: block.kind === 'signature' ? 'signature' : 'prose' };
        list.push({
          key,
          at,
          pending: false,
          kind: 'text',
          style,
          stated: block.kind === 'signature' || block.kind === 'speech' ? block.kind : 'plain',
          align: align ?? null,
          color: color ?? null,
          link: null,
          base: { language: required, text, stale: null },
          beside: beside === null ? null : { language: beside, text: held[beside] ?? '', stale },
          speaker:
            named === null ? null : { base: who, beside: beside === null ? null : (named[beside] ?? '') },
          block: {
            kind: 'text',
            style,
            text,
            ...(align === undefined ? {} : { align }),
            ...(color === undefined ? {} : { color }),
            ...role,
          },
        });
        targets.set(key, {
          kind: 'record',
          at,
          text: block.text,
          speaker: block.kind === 'speech' ? block.speaker : null,
        });
        break;
      }
      case 'picture': {
        const key = `picture/${++seen.picture}`;
        list.push(pictureRow(deps, key, at, block.asset, place(null)));
        targets.set(key, { kind: 'file', at, adds: false });
        break;
      }
      case 'voice': {
        const key = `voice/${++seen.voice}`;
        list.push({
          key,
          at,
          pending: false,
          kind: 'voice',
          slots: shown.map((language) =>
            voiceSlot(deps, language, block.assets[language] ?? null, place(language)),
          ),
          block: null,
        });
        targets.set(key, { kind: 'file', at, adds: false });
        break;
      }
      case 'blank':
        list.blank(block.lines);
        break;
    }
  }
  if (pending !== null && pending.at >= layout.length)
    list.push(pendingRow(row, deps, required, { ...pending, at: layout.length }, shown));
  if (pending !== null)
    targets.set(PENDING_KEY, { kind: 'file', at: Math.min(pending.at, layout.length), adds: true });
  return {
    view: {
      rows: list.rows,
      length: layout.length,
      editable: true,
      made: true,
      languages: { base: required, beside },
      note: null,
      absent: [],
    },
    targets,
    lead: required,
  };
}

/** What a block of a converted page the editor does not change says: what it is, what it does for the
 *  player, and how an author's own page does the same. */
function chipOf(
  deps: SheetRowsDeps,
  page: ConvertedPage,
  mark: ConvertedMark,
): Extract<SheetObject, { kind: 'chip' }> {
  const { marks } = deps.words.pages;
  const chip = (
    label: string,
    file: AssetId | null = null,
    nodes: readonly { readonly hx: number; readonly hy: number }[] = [],
  ) => ({
    kind: 'chip' as const,
    mark: mark.kind,
    label,
    explain: marks.explain[mark.kind],
    file,
    nodes,
  });
  switch (mark.kind) {
    case 'view': {
      // Each view by what it shows; one of a kind the book draws nothing for reads plainly.
      const nodes = mark.icons.flatMap((icon) => {
        const subject = userIconSubject(icon);
        return subject?.kind === 'node' ? [{ hx: subject.hx, hy: subject.hy }] : [];
      });
      const shown = mark.icons.map((icon) => {
        const subject = userIconSubject(icon);
        if (subject === null) return marks.view;
        if (subject.kind === 'node') return formatMessage(marks.viewNode, { x: subject.hx, y: subject.hy });
        return formatMessage(subject.kind === 'human' ? marks.viewHuman : marks.viewFigure, {
          id: subject.id,
        });
      });
      return chip(shown.join(marks.viewsJoiner), null, nodes);
    }
    case 'voice': {
      const asset = page.voices?.[mark.language]?.[String(mark.clip)];
      const name = asset === undefined ? null : deps.files.name(asset);
      return name === null || asset === undefined
        ? chip(marks.voiceNone)
        : chip(formatMessage(marks.voice, { name }), asset);
    }
    case 'move': {
      const { target } = mark;
      return target.kind === 'node'
        ? chip(formatMessage(marks.moveNode, { x: target.hx, y: target.hy }), null, [
            { hx: target.hx, hy: target.hy },
          ])
        : chip(formatMessage(marks.moveGroup[target.group], { id: target.id }));
    }
    case 'other':
      return chip(marks.other);
  }
}

function convertedSheet(
  row: PageRow,
  page: ConvertedPage,
  deps: SheetRowsDeps,
  pending: PendingObject | null,
): PageSheet {
  const { words, names } = deps;
  const own = words.pages;
  const view = convertedView(page, deps.required, deps.beside);
  const [lead, other] = view.languages;
  const absent = view.absent.map((language) => ({
    language,
    from: textReadingOrder(language).find((each) => (page.converted[each]?.length ?? 0) > 0) ?? null,
  }));
  const languages = { base: lead ?? null, beside: other ?? null };
  if (lead === undefined) {
    return {
      view: { rows: [], length: 0, editable: false, made: false, languages, note: null, absent },
      targets: new Map(),
      lead: null,
    };
  }
  const blocks = page.converted[lead] ?? [];
  const list = rowList();
  const targets = new Map<string, RowTarget>();
  const cell = (held: ParagraphCell | undefined) =>
    held === undefined ? null : { language: held.language, text: held.text, stale: null };
  for (const each of view.rows) {
    if (each.kind !== 'alone' && pending?.at === each.at) list.push(pendingRow(row, deps, lead, pending, []));
    const block = each.kind === 'alone' ? null : (blocks[each.at] ?? null);
    switch (each.kind) {
      case 'paragraph': {
        const [held, beside] = each.cells;
        const key = `paragraph/${each.at}`;
        list.push({
          key,
          at: each.at,
          pending: false,
          kind: 'text',
          style: held.style,
          stated: null,
          align: held.align,
          color: held.color,
          link: block?.kind === 'text' ? (block.link ?? null) : null,
          base: cell(held),
          beside: cell(beside),
          speaker: null,
          block,
        });
        const cells: Partial<Record<Language, number>> = { [lead]: each.at };
        if (beside !== undefined) cells[beside.language] = beside.block;
        targets.set(key, { kind: 'converted', at: each.at, cells });
        break;
      }
      case 'alone': {
        const held = each.cell;
        const key = `alone/${held.language}/${held.block}`;
        list.push({
          key,
          at: null,
          pending: false,
          kind: 'text',
          style: held.style,
          stated: null,
          align: held.align,
          color: held.color,
          link: null,
          base: null,
          beside: cell(held),
          speaker: null,
          block: null,
        });
        targets.set(key, { kind: 'converted', at: null, cells: { [held.language]: held.block } });
        break;
      }
      case 'blank':
        list.blank(each.lines);
        break;
      case 'picture': {
        const key = `picture/${each.at}`;
        list.push(pictureRow(deps, key, each.at, each.asset, slotPlace(row, lead, each.at, false, null)));
        targets.set(key, { kind: 'file', at: each.at, adds: false });
        break;
      }
      case 'mark': {
        const key = `chip/${each.at}`;
        list.push({ key, at: each.at, pending: false, ...chipOf(deps, page, each.mark), block });
        targets.set(key, { kind: 'block', at: each.at });
        break;
      }
    }
  }
  if (pending !== null && pending.at >= blocks.length)
    list.push(pendingRow(row, deps, lead, { ...pending, at: blocks.length }, []));
  if (pending !== null)
    targets.set(PENDING_KEY, { kind: 'file', at: Math.min(pending.at, blocks.length), adds: true });
  // A language laid out otherwise keeps its blocks as they are when the author adds, moves or removes one.
  const laid = new Set(laidLike(page, lead));
  const otherwise = LANGUAGES.filter(
    (language) => page.converted[language] !== undefined && !laid.has(language),
  );
  const note =
    otherwise.length === 0
      ? null
      : formatMessage(own.sheet.laidOtherwise, {
          languages: new Intl.ListFormat(deps.localeTag, { type: 'conjunction' }).format(
            otherwise.map((language) => names[language]),
          ),
        });
  return {
    view: { rows: list.rows, length: blocks.length, editable: true, made: false, languages, note, absent },
    targets,
    lead,
  };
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
