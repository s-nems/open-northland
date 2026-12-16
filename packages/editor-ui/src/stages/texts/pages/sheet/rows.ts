import type { AssetId, HypertextAlign, HypertextColor, Language, MapNode } from '@open-northland/data';
import type { MapContent } from '@open-northland/editor/model';
import type { ConvertedMark, MapTexts, PageRow } from '@open-northland/editor/texts';
import {
  type BookBlock,
  bookPictureFile,
  type Group,
  isPictureAsset,
  type Page,
  type TextId,
} from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/index.js';
import type { PageFiles } from '../../files/panel.js';
import type { PageFileUse, PageSlotPlace } from '../../files/session.js';
import type { FileSlotView } from '../../files/slot.js';
import type { StaleMarks } from '../../stale.js';
import type { AbsentLanguage } from '../absent-lines.js';
import type { CellMode } from './cell.js';
import {
  type MoveGroup,
  type MoveGroupChoice,
  type MoveShows,
  moveObject,
  type ViewGroupChoice,
  type ViewShows,
  viewObject,
} from './map-rows.js';

type TextsWords = EditorMessages['texts'];

/** A picture, a film, a recording or a map view the toolbar added, waiting for its file or what it
 *  shows before the block at `at`. */
export interface PendingObject {
  /** The page it waits on. */
  readonly page: string;
  readonly at: number;
  readonly kind: 'picture' | 'film' | 'voice' | 'view' | 'move';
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
  /** A picture, a film or a recording, or one waiting for its file. */
  | { readonly kind: 'file'; readonly at: number; readonly adds: boolean; readonly film: boolean }
  /** A map view, or one waiting for what it shows. */
  | { readonly kind: 'view'; readonly at: number; readonly adds: boolean }
  /** A converted page's move of the game's view, or one waiting for where it goes. */
  | { readonly kind: 'move'; readonly at: number; readonly adds: boolean }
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
  /** A film, which the book shows as its poster with a play mark. */
  | {
      readonly kind: 'film';
      /** The poster's own size in px, null while it waits for its file. */
      readonly size: { readonly width: number; readonly height: number } | null;
      readonly slot: FileSlotView;
      /** The film's name among the map's files, null without one. */
      readonly name: string | null;
    }
  | { readonly kind: 'voice'; readonly slots: readonly SheetVoiceSlot[] }
  | {
      readonly kind: 'view';
      /** Null while a new view waits for what it shows. */
      readonly shows: ViewShows | null;
      readonly label: string;
      /** The size the book draws it at alone on its row, in design px, and whether it is a figure card. */
      readonly box: { readonly w: number; readonly h: number; readonly card: boolean };
      /** Where „Pokaż na mapie” takes the view: its node, or the first placed person of its group. */
      readonly nodes: readonly MapNode[];
      /** The people groups of the page's scope, which a view of a person picks from. */
      readonly groups: readonly ViewGroupChoice[];
    }
  /** A converted page's move of the game's view as the page is read. */
  | {
      readonly kind: 'move';
      /** Null while a new move waits for where it goes. */
      readonly shows: MoveShows | null;
      readonly label: string;
      /** What it does for the player. */
      readonly explain: string;
      /** Where „Pokaż na mapie” takes the view: its node, or the things of its group. */
      readonly nodes: readonly MapNode[];
      /** The groups of the page's scope a move to each kind of thing picks from. */
      readonly groups: Readonly<Record<MoveGroup, readonly MoveGroupChoice[]>>;
    }
  /** A block of a converted page the editor moves and removes and does not change. */
  | {
      readonly kind: 'chip';
      readonly mark: Exclude<ConvertedMark['kind'], 'move'>;
      readonly label: string;
      /** What it does for the player and how an author's own page does the same. */
      readonly explain: string;
      /** The map's file it plays, which its link opens in „Pliki”. */
      readonly file: AssetId | null;
      /** The nodes of the page's map it shows or moves the view to. */
      readonly nodes: readonly MapNode[];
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
export type Ungapped = Omit<RowHead, 'gap'> & (SheetText | SheetObject);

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
  /** How the sheet names a people group: „„Bjarni””, or its number without a name. */
  readonly groupName: (group: Group) => string;
}

/** Where a slot of block `at` of `row` uploads into, read in `lead`: a film block's for `film`. */
export function slotPlace(
  row: PageRow,
  lead: Language,
  at: number,
  adds: boolean,
  language: Language | null,
  film = false,
): PageSlotPlace {
  return { kind: 'page', subMap: row.subMap, page: row.id, at, lead, adds, language, film };
}

/** Collects rows top down, each taking the empty lines read since the last. */
export function rowList() {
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

export function voiceSlot(
  deps: SheetRowsDeps,
  language: Language,
  asset: AssetId | null,
  place: PageSlotPlace,
) {
  return {
    language,
    slot: deps.files.view(asset, place),
    name: asset === null ? null : deps.files.name(asset),
  };
}

/** The pending object's row, its slots uploading into its place. */
export function pendingRow(
  row: PageRow,
  deps: SheetRowsDeps,
  lead: Language,
  pending: PendingObject,
  shown: readonly Language[],
): Ungapped {
  const film = pending.kind === 'film';
  const place = (language: Language | null) => slotPlace(row, lead, pending.at, true, language, film);
  const base = { key: PENDING_KEY, at: pending.at, pending: true, block: null };
  if (pending.kind === 'view') return { ...base, ...viewObject(deps, row.subMap, null) };
  if (pending.kind === 'move') return { ...base, ...moveObject(deps, row.subMap, null) };
  if (film)
    return { ...base, kind: 'film', size: null, slot: deps.files.view(null, place(null)), name: null };
  return pending.kind === 'picture'
    ? { ...base, kind: 'picture', size: null, slot: deps.files.view(null, place(null)) }
    : {
        ...base,
        kind: 'voice',
        slots: shown.map((language) => voiceSlot(deps, language, null, place(language))),
      };
}

/** A picture's row: the picture the map lists under `asset`, drawn by the size the map holds. */
export function pictureRow(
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
        : { kind: 'picture', file: bookPictureFile(picture), width: picture.width, height: picture.height },
  };
}

/** A film's row: the film the map lists under `asset`, drawn as the book draws it, by its poster. */
export function filmRow(
  deps: SheetRowsDeps,
  key: string,
  at: number,
  asset: AssetId,
  place: PageSlotPlace,
): Ungapped {
  const listed = deps.model.meta.assets.find((each) => each.id === asset);
  const film = listed?.type === 'video/webm' ? listed : null;
  const shown = deps.model.meta.assets.find((each) => each.id === film?.poster);
  const poster = shown !== undefined && isPictureAsset(shown) ? shown : null;
  return {
    key,
    at,
    pending: false,
    kind: 'film',
    size: poster === null ? null : { width: poster.width, height: poster.height },
    slot: deps.files.view(asset, place),
    name: film === null ? null : deps.files.name(asset),
    block:
      film === null || poster === null
        ? null
        : {
            kind: 'picture',
            file: bookPictureFile(poster),
            width: poster.width,
            height: poster.height,
            film: film.id,
          },
  };
}

/** The place of the first block of `page` that shows or plays `use`'s file: among an editor page's
 *  blocks, or among a converted page's blocks in `lead`; null where none does. */
export function fileBlockAt(page: Page, use: PageFileUse, lead: Language | null): number | null {
  if ('layout' in page) {
    const at = page.layout.findIndex((block) =>
      use.language === null
        ? (block.kind === 'picture' || block.kind === 'film') && block.asset === use.asset
        : block.kind === 'voice' && block.assets[use.language] === use.asset,
    );
    return at < 0 ? null : at;
  }
  const language = use.language ?? lead;
  const at = (language === null ? [] : (page.converted[language] ?? [])).findIndex((block) =>
    block.kind === 'picture'
      ? use.language === null && block.asset === use.asset
      : block.kind === 'voice' && use.language !== null && block.asset === use.asset,
  );
  return at < 0 ? null : at;
}
