import {
  type BriefingIconSubject,
  type BriefingViewTarget,
  callbackClip,
  type HypertextAlign,
  type HypertextColor,
  type HypertextUserIcon,
  iconSubject,
  LANGUAGES,
  type Language,
  textReadingOrder,
} from '@open-northland/data';
import {
  type AssetId,
  type BookBlock,
  convertedPictureAsset,
  convertedPictureFile,
  type Group,
  type GroupId,
  isPictureAsset,
  type Page,
  type PageView,
  type ParagraphRole,
  type SubMapId,
  type TextId,
  viewIcon,
} from '@open-northland/data/map-format';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import { type ConvertedPage, laidLike, type MapTexts, soleIcon } from '@open-northland/editor/texts';
import { viewSize } from '../../../../../hud/dom/mission-book/markup.js';
import { VIEW_BITMAPS } from '../../../../../hud/dom/mission-book/user-icons.js';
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

/** A picture, a recording or a map view the toolbar added, waiting for its file or what it shows
 *  before the block at `at`. */
export interface PendingObject {
  /** The page it waits on. */
  readonly page: string;
  readonly at: number;
  readonly kind: 'picture' | 'voice' | 'view' | 'move';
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

/** What a view of the sheet shows: the map round a node, or round a person of a people group or that
 *  person alone. A converted page names the group by its number: `group` is the people group of the
 *  scope under it, null for none. */
export type ViewShows =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: 'human' | 'figure'; readonly group: GroupId | null; readonly number: number | null };

/** A people group a view may show, as the sheet names it. */
export interface ViewGroupChoice {
  readonly id: GroupId;
  readonly name: string;
}

/** The things of a scope a move of the game's view may go to, by the groups that hold them. */
export type MoveGroup = Extract<BriefingViewTarget, { kind: 'group' }>['group'];
const MOVE_GROUP_KINDS: Readonly<Record<MoveGroup, Group['kind']>> = {
  human: 'people',
  vehicle: 'vehicles',
  house: 'buildings',
};

/** Where a move of the sheet takes the game's view: a node, or the things of a group, which the game
 *  knows by its number; `group` is the scope's group of that kind under it, null for none. */
export type MoveShows =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: MoveGroup; readonly group: GroupId | null; readonly number: number };

/** A group a move may go to, as the sheet names it, with the number the game knows it by. */
export interface MoveGroupChoice extends ViewGroupChoice {
  readonly number: number;
}

/** A node of the page's map. */
type MapNode = { readonly hx: number; readonly hy: number };

/** What an author cannot type and the sheet sets as a thing on a line of its own. */
export type SheetObject =
  | {
      readonly kind: 'picture';
      /** The picture's own size in px, null while it waits for its file. */
      readonly size: { readonly width: number; readonly height: number } | null;
      readonly slot: FileSlotView;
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
  /** How the sheet names a people group: „„Bjarni””, or its number without a name. */
  readonly groupName: (group: Group) => string;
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
  if (pending.kind === 'view') return { ...base, ...viewObject(deps, row.subMap, null) };
  if (pending.kind === 'move') return { ...base, ...moveObject(deps, row.subMap, null) };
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

/** The people groups of scope `subMap`, which a view of a person picks from. */
function peopleGroups(deps: SheetRowsDeps, subMap: SubMapId | null): readonly Group[] {
  return scopeOf(deps.model, subMap).script.groups.filter((group) => group.kind === 'people');
}

/** The view of `subject`, a converted page's user icon, as the sheet shows it: a person's group the
 *  people group of the scope with its number. */
function iconShows(deps: SheetRowsDeps, subMap: SubMapId | null, subject: BriefingIconSubject): ViewShows {
  if (subject.kind === 'node') return subject;
  const group = peopleGroups(deps, subMap).find((each) => each.number === subject.id);
  return { kind: subject.kind, group: group?.id ?? null, number: subject.id };
}

/** An editor page's view as the sheet shows it, a person's group with the number the game knows it by. */
function layoutShows(deps: SheetRowsDeps, subMap: SubMapId | null, view: PageView): ViewShows {
  if (view.kind === 'node') return view;
  const group = peopleGroups(deps, subMap).find((each) => each.id === view.group);
  return { kind: view.kind, group: view.group, number: group?.number ?? null };
}

/** The map view of the sheet that shows `shows` in scope `subMap`, or waits for it for null. */
function viewObject(
  deps: SheetRowsDeps,
  subMap: SubMapId | null,
  shows: ViewShows | null,
): Extract<SheetObject, { kind: 'view' }> {
  const { marks, sheet } = deps.words.pages;
  const groups = peopleGroups(deps, subMap);
  const card = shows?.kind === 'figure';
  const box = { ...viewSize(card ? VIEW_BITMAPS.card : VIEW_BITMAPS.map, card, 1), card };
  const named = (each: Extract<ViewShows, { kind: 'human' | 'figure' }>): string => {
    const group = groups.find((one) => one.id === each.group);
    return group === undefined
      ? formatMessage(sheet.view.missing, { number: each.number ?? '?' })
      : deps.groupName(group);
  };
  const person = (group: GroupId | null): readonly MapNode[] => {
    const first = scopeOf(deps.model, subMap).script.units.find(
      (unit) => unit.kind === 'person' && unit.group === group,
    );
    return first === undefined || group === null ? [] : [{ hx: first.hx, hy: first.hy }];
  };
  return {
    kind: 'view',
    shows,
    label:
      shows === null
        ? sheet.kinds.view
        : shows.kind === 'node'
          ? formatMessage(marks.viewNode, { x: shows.hx, y: shows.hy })
          : formatMessage(shows.kind === 'human' ? marks.viewHuman : marks.viewFigure, { id: named(shows) }),
    box,
    nodes:
      shows === null ? [] : shows.kind === 'node' ? [{ hx: shows.hx, hy: shows.hy }] : person(shows.group),
    groups: groups.map((group) => ({ id: group.id, name: deps.groupName(group) })),
  };
}

/** The move of the sheet to `target` in scope `subMap`, or one waiting for where it goes for null. */
function moveObject(
  deps: SheetRowsDeps,
  subMap: SubMapId | null,
  target: BriefingViewTarget | null,
): Extract<SheetObject, { kind: 'move' }> {
  const { marks, sheet } = deps.words.pages;
  const { script } = scopeOf(deps.model, subMap);
  const groupsOf = (kind: MoveGroup): readonly Group[] =>
    script.groups.filter((group) => group.kind === MOVE_GROUP_KINDS[kind]);
  const choices = (kind: MoveGroup): readonly MoveGroupChoice[] =>
    groupsOf(kind).map((group) => ({ id: group.id, name: deps.groupName(group), number: group.number }));
  const groups = { human: choices('human'), vehicle: choices('vehicle'), house: choices('house') };
  const moving = (shows: MoveShows | null, label: string, nodes: readonly MapNode[]) =>
    ({
      kind: 'move',
      shows,
      label,
      explain: shows === null ? '' : sheet.move.explain[shows.kind],
      nodes,
      groups,
    }) as const;
  if (target === null) return moving(null, sheet.kinds.move, []);
  if (target.kind === 'node')
    return moving(target, formatMessage(marks.moveNode, { x: target.hx, y: target.hy }), [
      { hx: target.hx, hy: target.hy },
    ]);
  const group = groupsOf(target.group).find((each) => each.number === target.id);
  const things =
    group === undefined ? [] : script.units.filter((unit) => 'group' in unit && unit.group === group.id);
  const name =
    group === undefined ? formatMessage(sheet.view.missing, { number: target.id }) : deps.groupName(group);
  return moving(
    { kind: target.group, group: group?.id ?? null, number: target.id },
    formatMessage(marks.moveGroup[target.group], { id: name }),
    things.map((unit) => ({ hx: unit.hx, hy: unit.hy })),
  );
}

/** The block the book reads a view as: a row of its one user icon; null for one it draws nothing for. */
function viewBlock(icon: HypertextUserIcon | null): BookBlock | null {
  return icon === null ? null : { kind: 'icons', icons: [icon], align: 'center' };
}

function layoutSheet(row: PageRow, deps: SheetRowsDeps, pending: PendingObject | null): PageSheet {
  const { required, beside, words, names } = deps;
  const layout = 'layout' in row.page ? row.page.layout : [];
  const shown = [required, ...(beside === null ? [] : [beside])];
  const list = rowList();
  const targets = new Map<string, RowTarget>();
  const seen = { picture: 0, voice: 0, view: 0 };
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
      case 'view': {
        const key = `view/${++seen.view}`;
        const shows = layoutShows(deps, row.subMap, block.shows);
        const icon = viewIcon(block.shows, scopeOf(deps.model, row.subMap).script.groups);
        list.push({
          key,
          at,
          pending: false,
          ...viewObject(deps, row.subMap, shows),
          block: viewBlock(icon),
        });
        targets.set(key, { kind: 'view', at, adds: false });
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
    targets.set(PENDING_KEY, {
      kind: pending.kind === 'view' ? 'view' : 'file',
      at: Math.min(pending.at, layout.length),
      adds: true,
    });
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
  subMap: SubMapId | null,
  page: ConvertedPage,
  mark: Exclude<ConvertedMark, { kind: 'move' }>,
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
      const views = mark.icons.map((icon) => {
        const subject = iconSubject(icon);
        return subject === null ? null : viewObject(deps, subMap, iconShows(deps, subMap, subject));
      });
      return chip(
        views.map((view) => view?.label ?? marks.view).join(marks.viewsJoiner),
        null,
        views.flatMap((view) => view?.nodes ?? []),
      );
    }
    case 'voice': {
      const asset = page.voices?.[mark.language]?.[String(mark.clip)];
      const name = asset === undefined ? null : deps.files.name(asset);
      return name === null || asset === undefined
        ? chip(marks.voiceNone)
        : chip(formatMessage(marks.voice, { name }), asset);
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
        // A row of one view is a view of the sheet, as an editor page's is; a row of several stays a chip.
        const icon = soleIcon(block ?? undefined);
        const subject = icon === null ? null : iconSubject(icon);
        if (subject !== null) {
          const key = `view/${each.at}`;
          const shown = viewObject(deps, row.subMap, iconShows(deps, row.subMap, subject));
          list.push({ key, at: each.at, pending: false, ...shown, block });
          targets.set(key, { kind: 'view', at: each.at, adds: false });
          break;
        }
        if (each.mark.kind === 'move') {
          const key = `move/${each.at}`;
          list.push({
            key,
            at: each.at,
            pending: false,
            ...moveObject(deps, row.subMap, each.mark.target),
            block,
          });
          targets.set(key, { kind: 'move', at: each.at, adds: false });
          break;
        }
        const key = `chip/${each.at}`;
        list.push({ key, at: each.at, pending: false, ...chipOf(deps, row.subMap, page, each.mark), block });
        targets.set(key, { kind: 'block', at: each.at });
        break;
      }
    }
  }
  if (pending !== null && pending.at >= blocks.length)
    list.push(pendingRow(row, deps, lead, { ...pending, at: blocks.length }, []));
  if (pending !== null)
    targets.set(PENDING_KEY, {
      kind: pending.kind === 'view' || pending.kind === 'move' ? pending.kind : 'file',
      at: Math.min(pending.at, blocks.length),
      adds: true,
    });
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
