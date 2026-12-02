import type { HypertextColor, Language } from '@open-northland/data';
import {
  type AssetId,
  type BriefingDocument,
  type Group,
  isPictureAsset,
  type Page,
  type PageView,
  type RuleId,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import {
  addPage,
  addParagraph,
  type BlockAt,
  deletePage,
  hasMadeUpLabel,
  joinParagraph,
  type MapTextEntry,
  type MapTexts,
  type MoveTarget,
  moveRowTo,
  removeRows,
  renamePage,
  setBlockMove,
  setBlockPicture,
  setBlockView,
  setBlockVoice,
  setConvertedText,
  setGapBefore,
  setTextLook,
  startPageTranslation,
  swapRows,
  type TextEdit,
  type TextLook,
  writeParagraphs,
} from '@open-northland/editor/texts';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { hasWords, searchWords } from '../../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import type { MapPick } from '../../../shell/armed.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { shownMapText } from '../../../shell/map-text.js';
import { noteCard } from '../../../shell/panels.js';
import type { ToastAction } from '../../../shell/toast.js';
import type { PageFiles } from '../files/panel.js';
import type { PageFileUse, PageSlotPlace } from '../files/session.js';
import { placeText } from '../row-words.js';
import type { StaleMarks } from '../stale.js';
import { type PageChange, pageChange, seenPages } from './changes.js';
import { openPageDeleteDialog } from './delete-dialog.js';
import { createPageEditor, type PageEditorEvents, type PageEditorView } from './editor.js';
import { createPageList, type PageListRow } from './list.js';
import {
  type PagePlace,
  type PageRow,
  type PageUse,
  pageKey,
  pageRows,
  pageTextIds,
  pageUses,
} from './rows.js';
import { pageSheet } from './sheet/page-sheet.js';
import {
  fileBlockAt,
  type PageSheet,
  PENDING_KEY,
  type PendingObject,
  type RowTarget,
  slotPlace,
} from './sheet/rows.js';
import type { ActiveRow, SheetSide } from './sheet/sheet.js';
import { styleOf } from './sheet/tools.js';
import './pages.css';
import './sheet/sheet.css';

/** The list stands beside the open page from this width of the tab on, in design px; narrower, a
 *  sheet would not fit beside it. */
const NARROW_TAB_WIDTH = 760;
/** Paragraphs part where a text holds a line with no words. */
const EMPTY_LINES = /\n\s*\n/u;

/** Where a rule shows a page: the line of its list. */
export interface RuleLineAt {
  readonly list: 'conditions' | 'actions';
  readonly index: number;
}

export interface PagesTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which a new page belongs to. */
  readonly scope: MapScopeModel;
  readonly texts: MapTexts;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  /** The language bar's second language, a view choice of the session. */
  readonly beside: () => Language | null;
  readonly stale: StaleMarks;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Put an edit of the pages in place as one undo step of the stage, which then draws the tab. */
  readonly commit: (edit: TextEdit) => void;
  /** Write a text of a page in `language`, as every text of the stage is written. */
  readonly commitText: (entry: MapTextEntry, language: Language, value: string) => void;
  /** Open rule `rule` of the scope shown at `line`, leaving the trail `trail` back here. */
  readonly openRule: (rule: RuleId, line: RuleLineAt, trail: string) => void;
  /** Show the main map or sub-map `subMap` in place of the one shown, open on its rule `rule`. */
  readonly openRuleIn: (subMap: SubMapId | null, rule: RuleId) => void;
  /** Open the recipe „Odprawa na start” of the Rules stage, leaving the trail `trail` back here. */
  readonly openOpening: (trail: string) => void;
  readonly toast: (text: string, action?: ToastAction) => void;
  readonly undo: () => void;
  /** The map's files the page's slots and its preview take. */
  readonly files: PageFiles;
  /** Show the map's file `id` in „Pliki”, the keyboard on its row. */
  readonly openFile: (id: AssetId) => void;
  /** Move the view to `nodes` of the main map or sub-map `subMap`, showing that map first. */
  readonly showNodes: (
    subMap: SubMapId | null,
    nodes: readonly { readonly hx: number; readonly hy: number }[],
  ) => void;
  /** Arm the map the view shows for `pick`, which a map view of a page of that map takes its place by. */
  readonly arm: (pick: MapPick) => void;
  /** End the armed pick without calling it cancelled. */
  readonly release: () => void;
}

export interface PagesTab {
  readonly element: HTMLElement;
  /** Draw the tab from the map as it stands. */
  show(): void;
  /** Open page `place`, the keyboard on the block of text `text` in `language`, or on its first
   *  heading or paragraph for null, or on its row where it holds none. */
  reveal(place: PagePlace, text: TextId | null, language: Language): void;
  /** Open converted page `place`, the keyboard on the paragraph block `block` holds in `language`. */
  revealParagraph(place: PagePlace, language: Language, block: number): void;
  /** Take the documents the map holds now as the ones a later change is told against. */
  remember(): void;
  /** What the documents' change since {@link remember} did to the pages; null when no page changed. */
  changed(): PageChange | null;
  /** Open the page `change` touched, the keyboard on the block it wrote or else on its row. */
  open(change: PageChange): void;
  /** Draw the open page's file slots again, as the uploads and the player stand. */
  showFiles(): void;
  /** How page `place` is named where the author reads it: its label, after a label the conversion
   *  made up the first rule that shows the page, and a sub-map's page after the sub-map's title. */
  nameOf(place: PagePlace): string;
  /** An upload into `place` was refused: the keyboard goes to the refusal while its page is open. */
  refused(place: PageSlotPlace): void;
  /** Open the page that uses a file, the keyboard on the block that holds it, or on its row. */
  revealFile(use: PageFileUse): void;
  /** The dialog that is open, which takes the keys. */
  dialog(): EditorDialog | null;
  /** Back from a rule a link led to: the keyboard returns to the link. */
  returned(): void;
  dispose(): void;
}

/**
 * The tab „Odprawy”: the pages of the main map and then of each sub-map in a list, the open one beside
 * it as a sheet of the game's mission book the author types into. Every edit is one undo step through
 * the texts model; the tab follows the documents the model holds, an undo included.
 */
export function createPagesTab(deps: PagesTabDeps): PagesTab {
  const { words, model, texts, names } = deps;
  const own = words.texts.pages;
  const indexes = new Map<SubMapId | null, ScriptIndex>();
  const indexOf = (scope: MapScopeModel): ScriptIndex => {
    let index = indexes.get(scope.subMap);
    if (index === undefined) {
      index = scriptIndex(scope);
      indexes.set(scope.subMap, index);
    }
    return index;
  };
  const required = (): Language => model.meta.language;
  const counted = (
    forms: PluralForms,
    count: number,
    params: Readonly<Record<string, number>> = {},
  ): string => formatMessage(pluralForm(count, forms, deps.localeTag), { ...params, count });

  /** The open page's key; the first page's when it is gone. */
  let selected: string | null = null;
  let rows: readonly PageRow[] = [];
  let dialog: EditorDialog | null = null;
  /** What the list's search reads, a view choice of the session. */
  let query = '';
  /** The link the keyboard left for the rule it opened. */
  let left: HTMLElement | null = null;
  /** The documents a later undo or redo is told against. */
  let seen = seenPages(model);
  /** The open page's sheet as last drawn. */
  let sheet: PageSheet | null = null;
  /** A picture, a recording or a map view the toolbar added, waiting for its file or what it shows;
   *  `uploading` names the slot a file converts for, its language or null for the picture. */
  let pending: (PendingObject & { readonly uploading?: { readonly language: Language | null } }) | null =
    null;
  /** The map view or move whose place the armed map waits for: its page's key and its row's. */
  let picking: { readonly page: string; readonly key: string } | null = null;
  /** The pages the list's search found when its words last changed; null while it reads nothing. */
  let found: ReadonlySet<string> | null = null;

  const root = element('div', 'editor-pages');
  const list = createPageList(own, {
    pick(key) {
      selected = key;
      show();
    },
    add,
    opening(control) {
      left = control;
      deps.openOpening(words.texts.tabs.pages);
    },
    search(next) {
      query = next;
      // The pages found now stay listed until the words change, whatever an edit makes of them.
      const wanted = searchWords(query);
      found =
        wanted.length === 0
          ? null
          : new Set(rows.filter((row) => hasWords(searchText(row), wanted)).map((row) => row.key));
      showList();
    },
  });
  const detail = element('div', 'editor-pages__detail');
  const editor = createPageEditor(words.texts, names, deps.files.context, deps.localeTag, {
    rename,
    delete: remove,
    sheet: sheetEvents(),
    toolbar: toolbarEvents(),
    startTranslation(language, from) {
      const row = current();
      if (row === undefined) return;
      if (!commit(startPageTranslation(model, row.subMap, row.id, language, from, names[language]))) return;
      if (!focusCell(language, 0)) list.focusCurrent();
    },
    openUse,
  });
  const page = editor.element;
  const empty = element('div', 'editor-pages__empty');
  detail.append(page, empty);
  root.append(list.element, detail);
  // A tab too narrow for the list beside a sheet stands the list over the open page.
  const sized =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          root.dataset.narrow = String(root.clientWidth < NARROW_TAB_WIDTH);
        });
  sized?.observe(root);

  const current = (): PageRow | undefined => rows.find((row) => row.key === selected);

  function openUse(rule: string, link: HTMLElement): void {
    const row = current();
    const use = row?.uses.find((each) => each.rule === rule);
    if (row === undefined || use === undefined) return;
    if (row.subMap !== deps.scope.subMap) {
      deps.openRuleIn(row.subMap, use.rule);
      return;
    }
    left = link;
    const trail = formatMessage(words.texts.where.page, { label: shownMapText(row.page.label) });
    deps.openRule(use.rule, { list: use.list, index: use.index }, trail);
  }

  /** The block at `at` of the open page, read in the language its blocks are. */
  function blockAt(at: number): BlockAt | null {
    const row = current();
    const lead = sheet?.lead ?? null;
    return row === undefined || lead === null ? null : { subMap: row.subMap, page: row.id, at, lead };
  }
  /** The target of row `key` of the open page. */
  const targetOf = (key: string): RowTarget | undefined => sheet?.targets.get(key);
  /** The block of row `key`; null for a row that holds none of the page's lead language. */
  function whereOf(key: string): BlockAt | null {
    const target = targetOf(key);
    return target === undefined || target.at === null ? null : blockAt(target.at);
  }
  /** The key of the row of the open page whose target `is` picks; null for none. */
  function keyWhere(is: (target: RowTarget) => boolean): string | null {
    for (const [key, target] of sheet?.targets ?? []) if (is(target)) return key;
    return null;
  }
  const isPending = (target: RowTarget): boolean =>
    (target.kind === 'file' || target.kind === 'view' || target.kind === 'move') && target.adds;
  const keyAt = (at: number): string | null => keyWhere((target) => target.at === at && !isPending(target));
  /** The kinds of the open page's blocks in the language they are read in. */
  function kinds(): readonly string[] {
    const held = current()?.page;
    const lead = sheet?.lead ?? null;
    if (held === undefined) return [];
    return ('layout' in held ? held.layout : lead === null ? [] : (held.converted[lead] ?? [])).map(
      (block) => block.kind,
    );
  }
  function commit(edit: TextEdit | null): boolean {
    if (edit === null) return false;
    deps.commit(edit);
    if (edit.clipped) deps.toast(words.texts.map.clipped);
    return true;
  }
  /** Puts the caret in the row of block `at`, or the keyboard on its object. */
  function land(at: number, caret: number | 'end' = 'end'): boolean {
    const key = keyAt(at);
    return key !== null && editor.sheet.focus(key, 'base', caret);
  }
  /** The language a side of the open page's sheet reads. */
  const languageOf = (side: SheetSide): Language | null =>
    (side === 'base' ? sheet?.view.languages.base : sheet?.view.languages.beside) ?? null;

  function sheetEvents(): PageEditorEvents['sheet'] {
    /** Where a slot of row `key` uploads into. */
    const placeOf = (key: string, language: Language | null): PageSlotPlace | null => {
      const row = current();
      const target = targetOf(key);
      const lead = sheet?.lead ?? null;
      if (row === undefined || target?.kind !== 'file' || lead === null) return null;
      return slotPlace(row, lead, target.at, target.adds, language);
    };
    /** A new empty paragraph before block `at`, the caret in it. */
    const addAt = (at: number): void => {
      const where = blockAt(at);
      if (where === null) return;
      if (commit(addParagraph(model, where))) land(at);
      else deps.toast(words.shell.noFreeId);
    };
    return {
      write(key, side, value, gone) {
        const language = languageOf(side);
        const where = whereOf(key);
        const held = sheet?.view.rows.find((each) => each.key === key);
        if (language === null || held === undefined) return;
        const parts = value
          .split(EMPTY_LINES)
          .map((part) => part.trim())
          .filter((part) => part !== '');
        if (side === 'beside' || where === null) {
          writeText(key, language, parts.join('\n'));
          return;
        }
        // A paragraph left without words takes no room in the book, so it goes; the page's last
        // row stays, for the author to write on.
        const body = held.kind === 'text' && held.style === 'body';
        const last = sheet?.view.rows.at(-1)?.key === key;
        if (gone && body && parts.length === 0 && !last) commit(removeRows(model, where, [where.at]));
        else if (held.kind === 'text' && (held.base?.text ?? '') === (parts[0] ?? '') && parts.length < 2)
          return;
        else if (parts.length > 1) commit(writeParagraphs(model, where, parts));
        else writeText(key, language, parts[0] ?? '');
      },
      speaker(key, side, name) {
        const row = current();
        const target = targetOf(key);
        const language = languageOf(side);
        if (row === undefined || target?.kind !== 'record' || target.speaker === null || language === null)
          return;
        const entry = texts.entryOf({ kind: 'record', subMap: row.subMap, text: target.speaker });
        if (entry !== undefined) deps.commitText(entry, language, name);
      },
      paragraphs(key, texts, caret) {
        const where = whereOf(key);
        if (where === null) return;
        if (!commit(writeParagraphs(model, where, texts))) {
          deps.toast(words.shell.noFreeId);
          return;
        }
        // Each new paragraph stands after its gap, two blocks on.
        const PER_PARAGRAPH = 2;
        land(where.at + PER_PARAGRAPH * (texts.length - 1), caret);
      },
      join(key, text, caret) {
        const where = whereOf(key);
        const at = sheet?.view.rows.findIndex((each) => each.key === key) ?? -1;
        const above = sheet?.view.rows[at - 1];
        if (where === null || above === undefined || above.at === null) return;
        const joined = joinParagraph(model, where, text);
        if (joined === 'tooLong') deps.toast(words.texts.map.joinTooLong);
        else if (commit(joined)) land(above.at, caret);
      },
      gap(key, lines) {
        const where = whereOf(key);
        if (where === null) return;
        const held = kinds();
        let from = where.at;
        while (held[from - 1] === 'blank') from--;
        if (commit(setGapBefore(model, where, lines))) land(from + (lines > 0 ? 1 : 0), 0);
      },
      move(key, by) {
        const where = whereOf(key);
        if (where === null) return;
        const held = kinds();
        /** The first block of the row at `at` with the empty lines before it. */
        const startOf = (at: number): number => {
          let from = at;
          while (held[from - 1] === 'blank') from--;
          return from;
        };
        let other = where.at + by;
        while (held[other] === 'blank') other += by;
        // The row lands where its neighbour's stood, each with its own empty lines.
        const to =
          by < 0 ? startOf(other) + where.at - startOf(where.at) : where.at + other - startOf(other) + 1;
        if (commit(swapRows(model, where, by))) land(to);
      },
      moveTo(key, before) {
        const where = whereOf(key);
        const to = before === null ? (sheet?.view.length ?? 0) : (targetOf(before)?.at ?? null);
        if (where === null || to === null) return;
        if (commit(moveRowTo(model, where, to))) editor.sheet.focus(key);
      },
      remove(keys) {
        if (keys.includes(PENDING_KEY)) {
          const at = pending?.at ?? 0;
          pending = null;
          show();
          if (!land(at)) land(at - 1);
          return;
        }
        const row = current();
        const lead = sheet?.lead ?? null;
        const ats = keys.flatMap((key) => targetOf(key)?.at ?? []);
        const [first] = [...ats].sort((a, b) => a - b);
        if (row === undefined || lead === null || first === undefined) return;
        for (const key of keys) if (targetOf(key)?.kind === 'file') stopPlaying(key);
        if (!commit(removeRows(model, { subMap: row.subMap, page: row.id, lead }, ats))) return;
        const next = sheet?.view.rows.find((each) => each.at !== null && each.at >= first - 1);
        const landed = next ?? sheet?.view.rows.at(-1);
        if (landed === undefined || !editor.sheet.focus(landed.key)) list.focusCurrent();
      },
      after(key) {
        const where = whereOf(key);
        if (where !== null) addAt(where.at + 1);
      },
      append() {
        addAt(sheet?.view.length ?? 0);
      },
      pick(key, language, id) {
        const row = current();
        const place = placeOf(key, language);
        if (row === undefined || place === null) return;
        const name = deps.files.pickName(place, id);
        stopPlaying(key, language, id);
        const picture = model.meta.assets.find((asset) => asset.id === id);
        const edit =
          language === null
            ? setBlockPicture(
                model,
                place,
                picture !== undefined && isPictureAsset(picture) ? picture : null,
                place.adds,
                name,
              )
            : setBlockVoice(model, place, language, id, place.adds, name);
        if (place.adds) {
          if (edit === null) return;
          pending = null;
        }
        if (!commit(edit)) return;
        deps.files.dismiss(place);
        // A row left without its file went: the keyboard stays at its place.
        const landed = place.adds ? keyAt(place.at) : key;
        if (landed === null || !editor.sheet.focus(landed)) {
          if (!land(place.at)) land(place.at - 1);
        }
      },
      upload(key, language, file) {
        const place = placeOf(key, language);
        if (place === null) return;
        if (place.adds && pending !== null) pending = { ...pending, uploading: { language } };
        deps.files.upload(file, place);
      },
      dismiss(key, language) {
        const place = placeOf(key, language);
        if (place !== null) deps.files.dismiss(place);
        editor.sheet.focusSlot(key, language, 'near');
      },
      // A group chosen in the panel is the row's answer: the map waits for its place no longer.
      view(key, shows) {
        endPick(key);
        if (!setView(key, shows)) redraw();
      },
      moveView(key, target) {
        endPick(key);
        if (!setMove(key, target)) redraw();
      },
      pickPlace,
      toggle: (id) => deps.files.media.toggle(id),
      openFile: (id) => deps.openFile(id),
      showOnMap: {
        words: words.shell,
        show(nodes) {
          const row = current();
          if (row !== undefined) deps.showNodes(row.subMap, nodes);
        },
      },
      openRule(from) {
        const [first] = current()?.uses ?? [];
        if (first !== undefined) openUse(first.rule, from);
      },
      leave: () => list.focusCurrent(),
    };
  }

  /** The map view of row `key`, or the one waiting for what it shows, shows `shows`: the keyboard lands
   *  on it. False when the map refused the change and the page stands as it was. */
  function setView(key: string, shows: PageView): boolean {
    const target = targetOf(key);
    const where = target?.kind === 'view' ? blockAt(target.at) : null;
    if (target?.kind !== 'view' || where === null) return false;
    const edit = setBlockView(model, where, shows, target.adds);
    if (edit === 'severalViews') deps.toast(words.texts.pages.sheet.view.severalViews);
    if (edit === null || edit === 'severalViews') return false;
    // The waiting row goes before the step draws the page.
    if (target.adds) pending = null;
    commit(edit);
    const landed = target.adds ? keyAt(where.at) : key;
    if (landed === null || !editor.sheet.focus(landed)) list.focusCurrent();
    return true;
  }

  /** The move of the game's view of row `key`, or the one waiting for where it goes, goes to `target`:
   *  the keyboard lands on it. False when the map refused the change and the page stands as it was. */
  function setMove(key: string, target: MoveTarget): boolean {
    const held = targetOf(key);
    const where = held?.kind === 'move' ? blockAt(held.at) : null;
    if (held?.kind !== 'move' || where === null) return false;
    const edit = setBlockMove(model, where, target, held.adds);
    if (edit === null) return false;
    // The waiting row goes before the step draws the page.
    if (held.adds) pending = null;
    commit(edit);
    const landed = held.adds ? keyAt(where.at) : key;
    if (landed === null || !editor.sheet.focus(landed)) list.focusCurrent();
    return true;
  }

  /** „Wskaż na mapie” of the map view or the move of row `key`: the map arms, and the place clicked is
   *  the one the view shows or the move goes to; until then the row shows a place as its choice and says
   *  where to click. A page of another map than the one the view shows says so instead. */
  function pickPlace(key: string): void {
    const row = current();
    if (row === undefined) return;
    const sheetWords = words.texts.pages.sheet;
    if (row.subMap !== deps.scope.subMap) {
      deps.toast(sheetWords.view.otherScope);
      return;
    }
    const moves = targetOf(key)?.kind === 'move';
    const own = moves ? sheetWords.move : sheetWords.view;
    const waits = { page: row.key, key };
    const place = (at: { readonly col: number; readonly row: number }): void => {
      if (picking === waits) picking = null;
      const node = { kind: 'node', hx: at.col, hy: at.row } as const;
      if (!(moves ? setMove(key, node) : setView(key, node))) redraw();
    };
    deps.arm({
      purpose: own.banner,
      mouse: own.mouse,
      drag: null,
      stays: false,
      picked: place,
      enter: place,
      cancelled: () => {
        if (picking === waits) {
          picking = null;
          redraw();
        }
        if (!editor.sheet.focus(key)) list.focusCurrent();
      },
    });
    picking = waits;
    redraw();
  }

  /** The armed map stops waiting for the place of row `key` of the open page, or of any row for null. */
  function endPick(key: string | null = null): void {
    if (picking === null || (key !== null && (picking.key !== key || picking.page !== current()?.key)))
      return;
    picking = null;
    deps.release();
  }

  /** The armed map stops waiting for a row the open page no longer holds as a map view or a move:
   *  its click would land nowhere. */
  function endStalePick(): void {
    const target = picking !== null && picking.page === current()?.key ? targetOf(picking.key) : undefined;
    if (target?.kind !== 'view' && target?.kind !== 'move') endPick();
  }

  /** Draw the open page again, as a pick of the map started or ended. */
  function redraw(): void {
    const row = current();
    if (row !== undefined) editor.show(editorView(row));
  }

  function toolbarEvents(): PageEditorEvents['toolbar'] {
    /** Sets `look` on the rows the toolbar acts on, as one step, the caret left where it was. */
    const set = (look: TextLook): void => {
      editor.sheet.flush();
      const row = current();
      const lead = sheet?.lead ?? null;
      const acted = editor.sheet.acted();
      // An alignment or an ink goes to the plain paragraphs alone: the book sets the rest its own way.
      const takes = (each: ActiveRow): boolean =>
        each.row.kind === 'text' && (look.style !== undefined || styleOf(each) === 'text');
      const ats = acted.flatMap((each) => (takes(each) ? (each.row.at ?? []) : []));
      if (row === undefined || lead === null || ats.length === 0) return;
      commit(setTextLook(model, { subMap: row.subMap, page: row.id, lead }, ats, look));
      refocus();
    };
    /** The caret goes back to its row after a control that took the keyboard. */
    const refocus = (): void => {
      const active = editor.sheet.active();
      if (active !== null && !editor.sheet.element.contains(document.activeElement))
        editor.sheet.focus(active.key, active.side);
    };
    return {
      style(choice) {
        editor.sheet.flush();
        const active = editor.sheet.active();
        const lead = sheet?.lead ?? null;
        if (active === null || active.row.kind !== 'text' || lead === null) return;
        const { key } = active;
        const titled = active.row.style === 'title';
        const heading: HypertextColor | null = choice === 'solemn' ? 'red' : null;
        // An editor page states what each paragraph is and keeps its words as typed. A converted
        // page's words tell the book: a signature or a spoken line gives its plain words back before
        // it takes another style, and a signature it takes writes them between tildes.
        const made = sheet?.view.made === true;
        if (!made && active.mode !== 'plain' && choice !== active.mode)
          writeText(key, lead, editor.sheet.valueAs(key, 'plain'));
        const untitled = titled ? { color: null } : {};
        if (choice === 'heading' || choice === 'solemn') set({ style: 'title', color: heading, align: null });
        else if (made) set({ style: choice === 'text' ? 'body' : choice, ...untitled });
        else if (titled) set({ style: 'body', color: null });
        if (!made && choice === 'signature') {
          const signed = editor.sheet.valueAs(key, 'signature');
          if (signed !== '') writeText(key, lead, signed);
        }
        if (choice === 'speech' || choice === 'signature') editor.sheet.restyle(key, choice);
        else if (choice === 'text') editor.sheet.restyle(key, 'plain');
        else refocus();
      },
      align: (choice) => set({ align: choice }),
      colour: (choice) => set({ color: choice === 'ink' ? null : choice }),
      insert(kind) {
        editor.sheet.flush();
        const row = current();
        const active = editor.sheet.active();
        if (row === undefined || sheet === null) return;
        // Under the caret's row, or at the page's end with the caret in none.
        const under = active === null ? null : (targetOf(active.key)?.at ?? null);
        pending = { page: row.key, at: under === null ? sheet.view.length : under + 1, kind };
        show();
        if (kind !== 'view' && kind !== 'move') {
          editor.sheet.focusSlot(PENDING_KEY, kind === 'picture' ? null : sheet.lead, 'near');
          return;
        }
        // A new view or move starts with its place, picked on the map; its panel offers a group instead.
        editor.sheet.focus(PENDING_KEY);
        if (row.subMap === deps.scope.subMap) pickPlace(PENDING_KEY);
      },
    };
  }

  /** The recording a slot of row `key` gives up stops playing. */
  function stopPlaying(key: string, language: Language | null = null, next: AssetId | null = null): void {
    const where = whereOf(key);
    const held = current()?.page;
    if (where === null || held === undefined || !('layout' in held)) return;
    const block = held.layout[where.at];
    const assets =
      block?.kind === 'voice'
        ? language === null
          ? Object.values(block.assets)
          : [block.assets[language]]
        : [];
    const playing = deps.files.media.current;
    if (playing !== null && assets.includes(playing) && playing !== next) deps.files.media.stop();
  }

  /** Writes the words of row `key` in `language`. */
  function writeText(key: string, language: Language, value: string): void {
    const row = current();
    const target = targetOf(key);
    if (row === undefined || target === undefined) return;
    if (target.kind === 'record') {
      const entry: MapTextEntry | undefined = texts.entryOf({
        kind: 'record',
        subMap: row.subMap,
        text: target.text,
      });
      if (entry !== undefined) deps.commitText(entry, language, value);
      return;
    }
    if (target.kind !== 'converted') return;
    const block = target.cells[language];
    if (block === undefined) return;
    const edit = setConvertedText(model, row.subMap, row.id, language, block, value);
    if (edit === null || edit === 'emptyLine') return;
    deps.commit(edit);
    if (edit.clipped) deps.toast(words.texts.map.clipped);
  }

  /** Puts the caret in the paragraph block `block` of the open converted page holds in `language`. */
  function focusCell(language: Language, block: number): boolean {
    const key = keyWhere((target) => target.kind === 'converted' && target.cells[language] === block);
    if (key === null) return false;
    return editor.sheet.focus(key, language === sheet?.lead ? 'base' : 'beside');
  }

  function add(): void {
    const { subMap } = deps.scope;
    const made = addPage(model, subMap, (number) => formatMessage(own.newLabel, { number }));
    if (made === null) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    selected = pageKey({ subMap, id: made.page });
    deps.commit(made.edit);
    // The author starts in the page's title, as on a sheet of paper.
    if (!land(0, 0)) editor.focusName();
  }

  function rename(value: string): void {
    const row = current();
    if (row === undefined) return;
    const edit = renamePage(model, row.subMap, row.id, value);
    deps.commit(edit);
    const label = scopeOf(model, row.subMap).briefing.pages.find((each) => each.id === row.id)?.label ?? '';
    if (edit.clipped) deps.toast(words.texts.map.clipped);
    else if (value.trim() !== '' && label !== value.trim()) {
      deps.toast(formatMessage(own.renamed, { label: shownMapText(label) }));
    }
  }

  function remove(): void {
    const row = current();
    if (row === undefined) return;
    const at = rows.indexOf(row);
    const run = (): void => {
      // The page after it opens, or the one before it when it was the last.
      selected = (rows[at + 1] ?? rows[at - 1])?.key ?? null;
      deps.commit(deletePage(model, row.subMap, row.id));
      list.focusCurrent();
      deps.toast(formatMessage(own.deleted, { label: shownMapText(row.page.label) }), {
        label: words.shell.undo,
        run: deps.undo,
      });
    };
    if (row.uses.length === 0) {
      run();
      return;
    }
    dialog = openPageDeleteDialog({
      words: own.dialog,
      label: row.page.label,
      rules: row.uses.map(useText),
      localeTag: deps.localeTag,
      scale: deps.scale(),
      confirm: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  function ruleText(use: PageUse): string {
    const where = { kind: 'rule', rule: use.rule, number: use.number, label: use.label } as const;
    return placeText(where, null, model, words.texts);
  }

  function useText(use: PageUse): string {
    const rule = ruleText(use);
    return use.skipped ? `${rule}${words.texts.map.metaJoiner}${words.texts.table.skipped}` : rule;
  }

  /** What tells a page whose label the conversion made up from the others: the first of the rules
   *  `uses` that show it; null for a page that needs none or that no rule shows. */
  function shownWhere(briefing: BriefingDocument, page: Page, uses: readonly PageUse[]): string | null {
    const [first, ...others] = uses;
    if (first === undefined || !hasMadeUpLabel(briefing, page)) return null;
    return formatMessage(others.length === 0 ? own.usedBy : own.usedByMore, { rule: ruleText(first) });
  }

  function nameOf({ subMap, id }: PagePlace): string {
    const scope = subMap === null ? model.main : model.subMaps.get(subMap);
    const held = scope?.briefing.pages.find((each) => each.id === id);
    if (scope === undefined || held === undefined) return '';
    const where = shownWhere(scope.briefing, held, pageUses(indexOf(scope), id));
    const name = where === null ? held.label : formatMessage(own.named, { label: held.label, where });
    // A sub-map's page may bear the label of a page of the main map.
    if (subMap === null) return name;
    const title = placeText({ kind: 'subMap', subMap }, null, model, words.texts);
    return formatMessage(words.texts.where.scoped, { subMap: title, where: name });
  }

  /** What a search finds page `row` by: its name, the rules that show it, and its words in the
   *  required language and the second one. */
  function searchText(row: PageRow): string {
    const shown = [required(), deps.beside()].filter((language) => language !== null);
    const { page } = row;
    const words =
      'converted' in page
        ? shown.flatMap((language) =>
            (page.converted[language] ?? []).flatMap((block) =>
              block.kind === 'paragraph' ? [block.words] : [],
            ),
          )
        : pageTextIds(page).flatMap((text) => {
            const held = texts.entryOf({ kind: 'record', subMap: row.subMap, text })?.words ?? {};
            return shown.flatMap((language) => held[language] ?? []);
          });
    return [page.label, ...row.uses.map(ruleText), ...words].join('\n');
  }

  function editorView(row: PageRow): PageEditorView {
    // A picture or a recording that converted into its waiting row holds it now: the row goes.
    if (pending?.uploading !== undefined) {
      const place = slotPlace(row, sheet?.lead ?? required(), pending.at, true, pending.uploading.language);
      const slot = deps.files.view(null, place);
      if (!slot.converting && slot.refusals.length === 0) pending = null;
    }
    if (pending !== null && pending.page !== row.key) pending = null;
    sheet = pageSheet(
      row,
      {
        words: words.texts,
        names,
        model,
        texts,
        stale: deps.stale,
        files: deps.files,
        localeTag: deps.localeTag,
        required: required(),
        beside: deps.beside(),
        groupName,
      },
      pending,
    );
    endStalePick();
    return {
      label: row.page.label,
      sheet: sheet.view,
      picking: picking?.key ?? null,
      uses: row.uses.map((use) => ({ rule: use.rule, text: useText(use) })),
    };
  }

  /** A group as the sheet names it: „„Bjarni””, or its number without a name. */
  function groupName(group: Group): string {
    const { values } = words.rules.vocabulary;
    return group.label === undefined
      ? formatMessage(values.numbered, { number: group.number })
      : formatMessage(values.quoted, { text: group.label });
  }

  function listRows(listed: readonly PageRow[]): PageListRow[] {
    const beside = deps.beside();
    return listed.map((row, at) => {
      const where = shownWhere(scopeOf(model, row.subMap).briefing, row.page, row.uses);
      const { label } = row.page;
      return {
        key: row.key,
        label,
        where,
        tip: where === null ? label : formatMessage(own.named, { label, where }),
        state: !row.made
          ? own.converted
          : row.missing && beside !== null
            ? formatMessage(own.missing, { language: names[beside] })
            : own.made,
        rules: row.uses.length === 0 ? own.noRules : counted(own.rules, row.uses.length),
        heading:
          row.subMap !== null && listed[at - 1]?.subMap !== row.subMap
            ? placeText({ kind: 'subMap', subMap: row.subMap }, null, model, words.texts)
            : null,
      };
    });
  }

  function showEmpty(): void {
    const skirmish = model.editor.kind === 'skirmish';
    const card = noteCard(own.empty.title, skirmish ? own.empty.skirmish : own.empty.scenario);
    const buttons = element('p', 'editor-note');
    write(buttons, own.empty.buttons);
    empty.replaceChildren(card, ...(skirmish ? [] : [buttons]));
  }

  /** Draw the list alone, as a search does: the open page and its book stay as they are. */
  function showList(): void {
    const kept = found;
    const listed = kept === null ? rows : rows.filter((row) => kept.has(row.key));
    const said = kept === null ? '' : counted(own.foundPages, rows.length, { matched: listed.length });
    list.show(listRows(listed), selected, said);
  }

  function show(): void {
    rows = pageRows(model, texts, indexOf, required(), deps.beside());
    if (current() === undefined) selected = rows[0]?.key ?? null;
    showList();
    const row = current();
    setHidden(page, row === undefined);
    setHidden(empty, row !== undefined);
    if (row === undefined) {
      sheet = null;
      endStalePick();
      showEmpty();
      return;
    }
    editor.show(editorView(row));
  }

  /** Puts the keyboard on block `at` of the open page: the caret in its words in `language`, or its
   *  slot from afar, or its object; false when the page shows no such block. */
  function focusBlock(at: number, language: Language | null): boolean {
    const key = keyAt(at);
    const target = key === null ? undefined : targetOf(key);
    if (key === null || target === undefined) return false;
    if (target.kind === 'file') return editor.sheet.focusSlot(key, language, 'afar');
    const beside = language !== null && language === sheet?.view.languages.beside;
    return editor.sheet.focus(key, beside ? 'beside' : 'base');
  }

  return {
    element: root,
    show,
    reveal(place, text, language) {
      selected = pageKey(place);
      show();
      const names = (target: RowTarget): boolean =>
        target.kind === 'record' && (text === null || target.text === text || target.speaker === text);
      const key = keyWhere(names);
      const target = key === null ? undefined : targetOf(key);
      const part = text !== null && target?.kind === 'record' && target.speaker === text ? 'who' : 'text';
      const beside = language === sheet?.view.languages.beside;
      if (key === null || !editor.sheet.focus(key, beside ? 'beside' : 'base', 'end', part))
        list.focusCurrent();
    },
    revealParagraph(place, language, block) {
      selected = pageKey(place);
      show();
      if (!focusCell(language, block)) list.focusCurrent();
    },
    remember() {
      seen = seenPages(model);
    },
    changed: () => pageChange(seen, model),
    open(change) {
      selected = change.place === null ? null : pageKey(change.place);
      show();
      const block = change.block;
      if (block === undefined) {
        list.focusCurrent();
        return;
      }
      const row = current();
      // A converted page's block of the second language is its paragraph beside the first's; a
      // change of its layout names the first language that holds it, whichever the page is read in.
      const lead = sheet?.lead ?? null;
      const cell =
        row !== undefined && 'converted' in row.page && block.language !== null && block.language !== lead;
      const landed =
        (cell && block.language !== null && focusCell(block.language, block.at)) ||
        focusBlock(block.at, cell ? null : block.language);
      if (!landed) list.focusCurrent();
    },
    showFiles() {
      const row = current();
      if (row !== undefined) editor.show(editorView(row));
    },
    nameOf,
    refused(place) {
      const row = current();
      if (row === undefined || row.subMap !== place.subMap || row.id !== place.page) return;
      editor.show(editorView(row));
      const key = place.adds ? PENDING_KEY : keyAt(place.at);
      if (key !== null) editor.sheet.focusRefusal(key, place.language);
    },
    revealFile(use) {
      selected = pageKey({ subMap: use.subMap, id: use.page });
      show();
      const held = current()?.page;
      const at = held === undefined ? null : fileBlockAt(held, use, sheet?.lead ?? null);
      if (at === null || !focusBlock(at, use.language)) list.focusCurrent();
    },
    dialog: () => dialog,
    returned() {
      left?.focus();
      left = null;
    },
    dispose() {
      dialog?.close();
      sized?.disconnect();
      editor.sheet.dispose();
    },
  };
}
