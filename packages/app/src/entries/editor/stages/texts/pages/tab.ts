import { isLanguage, type Language } from '@open-northland/data';
import {
  type AssetId,
  type BriefingDocument,
  convertedPictureAsset,
  editorPageClips,
  isPictureAsset,
  type Page,
  type PageSources,
  type RuleId,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import {
  addBlock,
  addPage,
  type BlockAt,
  deletePage,
  hasMadeUpLabel,
  type MapTextEntry,
  type MapTexts,
  moveBlock,
  removeBlock,
  renamePage,
  setBlankLines,
  setBlockAlign,
  setBlockColor,
  setBlockPicture,
  setBlockStyle,
  setBlockVoice,
  setConvertedText,
  startPageTranslation,
  type TextEdit,
} from '@open-northland/editor/texts';
import { voiceRecordings } from '../../../../../content/map-source/briefing-voices.js';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { hasWords, searchWords } from '../../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { shownMapText } from '../../../shell/map-text.js';
import { noteCard } from '../../../shell/panels.js';
import type { ToastAction } from '../../../shell/toast.js';
import type { PageFiles } from '../files/panel.js';
import type { PageFileUse, PageSlotPlace } from '../files/session.js';
import { placeText } from '../row-words.js';
import type { StaleMarks } from '../stale.js';
import type { BlockListEvents } from './block-list.js';
import {
  type BlockTarget,
  fileBlockAt,
  type PageBlocks,
  PENDING_KEY,
  type PendingBlock,
  pageBlocks,
  slotPlace,
} from './block-rows.js';
import { createPageBook, type PageBookView } from './book.js';
import { bookBlock, pageBookView, segmentBlock, type TypedText } from './book-view.js';
import { type PageChange, pageChange, seenPages } from './changes.js';
import { openPageDeleteDialog } from './delete-dialog.js';
import { createPageEditor, type PageEditorView } from './editor.js';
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
import './pages.css';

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

/** How long after a keystroke the book shows a text as typed, in ms; an editor design value. */
const TYPING_PREVIEW_MS = 250;

/**
 * The tab „Odprawy”: the pages of the main map and then of each sub-map in a list, the open one beside
 * it as a list of its blocks with its preview in the game's mission book. Every edit is one undo step
 * through the texts model; the tab follows the documents the model holds, an undo included.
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

  /** Per briefing read, the clips its editor pages speak and the recording each clip plays. */
  const voicing = new WeakMap<
    BriefingDocument,
    { readonly clips: PageSources['clips']; readonly recordings: ReadonlyMap<string, AssetId> }
  >();
  const voicingOf = (briefing: BriefingDocument) => {
    let known = voicing.get(briefing);
    if (known === undefined) {
      known = { clips: editorPageClips(briefing), recordings: voiceRecordings(briefing) };
      voicing.set(briefing, known);
    }
    return known;
  };

  /** The open page's key; the first page's when it is gone. */
  let selected: string | null = null;
  /** The language the preview reads, a view choice of the session. */
  let previewLanguage: Language | null = null;
  /** The bar's second language the preview last turned to: a new one turns the book to it. */
  let previewFor: Language | null = null;
  let rows: readonly PageRow[] = [];
  let dialog: EditorDialog | null = null;
  /** What the list's search reads, a view choice of the session. */
  let query = '';
  /** The link the keyboard left for the rule it opened. */
  let left: HTMLElement | null = null;
  /** The documents a later undo or redo is told against. */
  let seen = seenPages(model);
  /** The open page's blocks as last drawn. */
  let blocks: PageBlocks | null = null;
  /** A picture or a recording a „+” added, waiting for its file; `uploading` names the slot a file
   *  converts for, its language or null for the picture. */
  let pending: (PendingBlock & { readonly uploading?: { readonly language: Language | null } }) | null = null;
  /** The block the keyboard was last in, which the preview button keeps in view. */
  let lastBlock: string | null = null;
  let typed: TypedText | null = null;
  /** The page the book shows, as last drawn. */
  let shownBook: PageBookView | null = null;
  let typingTimer: ReturnType<typeof setTimeout> | null = null;
  /** The pages the list's search found when its words last changed; null while it reads nothing. */
  let found: ReadonlySet<string> | null = null;
  /** The preview stands beside the form in place of the page list, a view choice of the session. */
  let besidePreview = false;

  const root = element('div', 'editor-pages');
  const list = createPageList(own, {
    pick(key) {
      selected = key;
      lastBlock = null;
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
  const page = element('article', 'editor-pages__page');
  const editor = createPageEditor(words.texts, names, deps.files.context, {
    rename,
    delete: remove,
    preview() {
      besidePreview = !besidePreview;
      placePreview();
      // The form stays at the block the author was in.
      if (lastBlock !== null) editor.blocks.reveal(lastBlock);
      editor.focusPreview();
    },
    blocks: blockEvents(),
    openUse(rule, link) {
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
    },
  });
  const book = createPageBook(
    own,
    (language) => {
      previewLanguage = language;
      show();
    },
    { media: deps.files.media, pictureUrl },
    focusSegment,
  );
  // The book stays in view beside a long form only as far as the form goes, never over the rules.
  const sides = element('div', 'editor-pages__sides');
  sides.append(editor.element, book.element);
  page.append(sides, editor.usedBy);
  const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => placePreview());
  sized?.observe(root);
  const empty = element('div', 'editor-pages__empty');
  detail.append(page, empty);
  root.append(list.element, detail);

  const current = (): PageRow | undefined => rows.find((row) => row.key === selected);
  /** Says where the preview stands, and offers the book-beside button while the window is too narrow for the
   *  list, the form and the book side by side. */
  function placePreview(): void {
    root.dataset.preview = besidePreview ? 'beside' : 'under';
    const under = book.element.offsetTop > editor.element.offsetTop;
    editor.offerPreview(besidePreview || under, besidePreview);
  }
  /** Esc in a field that holds nothing typed: the keyboard goes to the page's row, or to the
   *  book-beside button while the list is away. */
  function leaveField(): void {
    if (besidePreview) editor.focusPreview();
    else list.focusCurrent();
  }
  /** Where the preview shows a page's picture file from: the session's bytes of the picture the map
   *  lists of the type the file names, else nowhere. */
  function pictureUrl(file: string): string | null {
    const { id, type } = convertedPictureAsset(file);
    const listed = model.meta.assets.find((asset) => asset.id === id);
    const shown = listed !== undefined && isPictureAsset(listed) && listed.type === type;
    return shown ? deps.files.media.url(id) : null;
  }

  /** The block at `at` of the open page, read in the language its blocks are. */
  function blockAt(at: number): BlockAt | null {
    const row = current();
    const lead = blocks?.lead ?? null;
    return row === undefined || lead === null ? null : { subMap: row.subMap, page: row.id, at, lead };
  }
  /** The target of block row `key` of the open page. */
  const targetOf = (key: string): BlockTarget | undefined => blocks?.targets.get(key);
  /** The key of the row of the open page whose target `is` picks; null for none. */
  function keyWhere(is: (target: BlockTarget) => boolean): string | null {
    for (const [key, target] of blocks?.targets ?? []) if (is(target)) return key;
    return null;
  }
  const isPending = (target: BlockTarget): boolean => target.kind === 'file' && target.adds;
  const keyAt = (at: number): string | null => keyWhere((target) => target.at === at && !isPending(target));
  /** What page `row`'s editor blocks render from, as the game reads them. */
  function sourcesOf(row: PageRow): PageSources {
    const scope = scopeOf(model, row.subMap);
    return { strings: scope.strings, assets: model.meta.assets, clips: voicingOf(scope.briefing).clips };
  }
  function commit(edit: TextEdit | null): boolean {
    if (edit === null) return false;
    deps.commit(edit);
    return true;
  }

  function blockEvents(): BlockListEvents {
    const at = (key: string): BlockAt | null => {
      const target = targetOf(key);
      return target === undefined || target.at === null ? null : blockAt(target.at);
    };
    /** Where a slot of block row `key` uploads into. */
    const placeOf = (key: string, language: Language | null): PageSlotPlace | null => {
      const row = current();
      const target = targetOf(key);
      const lead = blocks?.lead ?? null;
      if (row === undefined || target?.kind !== 'file' || lead === null) return null;
      return slotPlace(row, lead, target.at, target.adds, language);
    };
    return {
      add(place, kind) {
        const where = blockAt(place);
        const row = current();
        if (where === null || row === undefined) return;
        if (kind === 'picture' || kind === 'voice') {
          pending = { page: row.key, at: place, kind };
          show();
          editor.blocks.focusSlot(PENDING_KEY, kind === 'picture' ? null : (blocks?.lead ?? null), 'near');
          return;
        }
        if (!commit(addBlock(model, where, kind))) {
          deps.toast(words.shell.noFreeId);
          return;
        }
        const key = keyAt(place);
        if (key === null) return;
        const lead = blocks?.lead ?? required();
        if (kind === 'blank' || !editor.blocks.focusText(key, lead)) editor.blocks.focusBlock(key);
      },
      move(place, by) {
        const where = blockAt(place);
        if (where !== null && commit(moveBlock(model, where, by)))
          editor.blocks.focusControl(place + by, by < 0 ? 'up' : 'down');
      },
      remove(row) {
        if (row.pending) {
          pending = null;
          show();
          editor.blocks.focusAdder(row.at ?? 0);
          return;
        }
        const where = row.at === null ? null : blockAt(row.at);
        if (where === null) return;
        const before = targetOf(row.key);
        if (before?.kind === 'file') stopPlaying(row.key);
        if (commit(removeBlock(model, where))) editor.blocks.focusAdder(where.at);
      },
      style(key, style) {
        const where = at(key);
        if (where !== null) commit(setBlockStyle(model, where, style));
      },
      align(key, align) {
        const where = at(key);
        if (where !== null) commit(setBlockAlign(model, where, align));
      },
      color(key, color) {
        const where = at(key);
        if (where !== null) commit(setBlockColor(model, where, color));
      },
      lines(place, count) {
        const where = blockAt(place);
        if (where !== null) commit(setBlankLines(model, where, count));
      },
      commit: writeText,
      typing(key, language, value) {
        if (typingTimer !== null) clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
          typingTimer = null;
          const row = current();
          const target = targetOf(key);
          if (row === undefined || target === undefined) return;
          typed = { page: row.key, target, language, text: value };
          // The book reads the language the author writes in, and shows the text as typed.
          if (language === required() || language === deps.beside()) previewLanguage = language;
          book.show(bookView(row));
          turnBookTo(target);
        }, TYPING_PREVIEW_MS);
      },
      focused(key, language) {
        lastBlock = key;
        const target = targetOf(key);
        // The book keeps its language: it only turns to a block it reads.
        const reads = language === null || language === (previewLanguage ?? required());
        if (target !== undefined && (reads || current()?.made === true)) turnBookTo(target);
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
        // A block left without its file went: the keyboard stays at its place, on the „+” there.
        const landed = place.adds ? keyAt(place.at) : key;
        if (landed === null || !editor.blocks.focusSlot(landed, language, 'near'))
          editor.blocks.focusAdder(place.at);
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
        editor.blocks.focusSlot(key, language, 'near');
      },
      toggle: (id) => deps.files.media.toggle(id),
      openFile: (id) => deps.openFile(id),
      startTranslation(language, from) {
        const row = current();
        if (row === undefined) return;
        if (!commit(startPageTranslation(model, row.subMap, row.id, language, from, names[language]))) return;
        if (!focusCell(language, 0)) list.focusCurrent();
      },
      leave: leaveField,
    };
  }

  /** The recording a slot of block row `key` gives up stops playing. */
  function stopPlaying(key: string, language: Language | null = null, next: AssetId | null = null): void {
    const target = targetOf(key);
    const where = target === undefined || target.at === null ? null : blockAt(target.at);
    const page = current()?.page;
    if (where === null || page === undefined || !('layout' in page)) return;
    const block = page.layout[where.at];
    const held =
      block?.kind === 'voice'
        ? language === null
          ? Object.values(block.assets)
          : [block.assets[language]]
        : [];
    const playing = deps.files.media.current;
    if (playing !== null && held.includes(playing) && playing !== next) deps.files.media.stop();
  }

  /** Writes the text of block row `key` in `language`; answers why it was not taken, or null. */
  function writeText(key: string, language: Language, value: string): string | null {
    const row = current();
    const target = targetOf(key);
    if (row === undefined || target === undefined) return null;
    if (target.kind === 'record') {
      const entry: MapTextEntry | undefined = texts.entryOf({
        kind: 'record',
        subMap: row.subMap,
        text: target.text,
      });
      if (entry !== undefined) deps.commitText(entry, language, value);
      return null;
    }
    if (target.kind !== 'converted') return null;
    const block = target.cells[language];
    if (block === undefined) return null;
    const edit = setConvertedText(model, row.subMap, row.id, language, block, value);
    if (edit === 'emptyLine') return own.paragraphRefusals.emptyLine;
    if (edit !== null) deps.commit(edit);
    return null;
  }

  /** Puts the keyboard on the paragraph block `block` of the open converted page holds in `language`. */
  function focusCell(language: Language, block: number): boolean {
    const key = keyWhere((target) => target.kind === 'converted' && target.cells[language] === block);
    return key !== null && editor.blocks.focusText(key, language);
  }

  /** Puts the keyboard on the block of the open page the book's segment `segment` shows. */
  function focusSegment(segment: number): void {
    const row = current();
    const read = shownBook?.page;
    if (row === undefined || read === undefined) return;
    const shown = previewLanguage ?? required();
    const at = segmentBlock(row.page, read, segment, sourcesOf(row), shown);
    if (at === null) return;
    const lang = read.lang !== null && isLanguage(read.lang) ? read.lang : shown;
    if (row.made || lang === blocks?.lead) focusBlock(at, row.made ? null : lang);
    else focusCell(lang, at);
  }

  /** Turns the book to the spread that shows `target`'s block in the language it reads. */
  function turnBookTo(target: BlockTarget): void {
    const row = current();
    if (row === undefined) return;
    const shown = previewLanguage ?? required();
    const at = bookBlock(row.page, target, sourcesOf(row), shown, blocks?.lead ?? null);
    if (at !== null) book.turnTo(at);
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
    editor.focusName();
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
            (page.converted[language] ?? []).flatMap((block) => (block.kind === 'text' ? [block.text] : [])),
          )
        : pageTextIds(page).flatMap((text) => {
            const held = texts.entryOf({ kind: 'record', subMap: row.subMap, text })?.words ?? {};
            return shown.flatMap((language) => held[language] ?? []);
          });
    return [page.label, ...row.uses.map(ruleText), ...words].join('\n');
  }

  function editorView(row: PageRow): PageEditorView {
    // A picture or a recording that converted into its waiting block holds it now: the block goes.
    if (pending?.uploading !== undefined) {
      const place = slotPlace(row, blocks?.lead ?? required(), pending.at, true, pending.uploading.language);
      const slot = deps.files.view(null, place);
      if (!slot.converting && slot.refusals.length === 0) pending = null;
    }
    if (pending !== null && pending.page !== row.key) pending = null;
    blocks = pageBlocks(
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
      },
      pending,
    );
    return {
      label: row.page.label,
      blocks: blocks.view,
      uses: row.uses.map((use) => ({ rule: use.rule, text: useText(use) })),
    };
  }

  function bookView(row: PageRow): PageBookView {
    const main = required();
    const beside = deps.beside();
    if (beside !== previewFor) {
      previewFor = beside;
      previewLanguage = beside ?? main;
    }
    if (previewLanguage !== main && previewLanguage !== beside) previewLanguage = main;
    shownBook = pageBookView(row, {
      model,
      words: words.texts,
      names,
      media: deps.files.media,
      pictureUrl,
      voicing: voicingOf(scopeOf(model, row.subMap).briefing),
      languages: { main, beside, shown: previewLanguage ?? main },
      typed: typed?.page === row.key ? typed : null,
    });
    return shownBook;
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
    const skirmish = model.meta.kind === 'skirmish';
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
    // What was typed into a field is written or put back by now.
    if (typingTimer !== null) clearTimeout(typingTimer);
    typingTimer = null;
    typed = null;
    showList();
    placePreview();
    const row = current();
    setHidden(page, row === undefined);
    setHidden(empty, row !== undefined);
    if (row === undefined) {
      blocks = null;
      showEmpty();
      return;
    }
    editor.show(editorView(row));
    book.show(bookView(row));
  }

  /** Puts the keyboard on block `at` of the open page in `language`: its field, its slot from afar, or
   *  its body; false when the page shows no such block. */
  function focusBlock(at: number, language: Language | null): boolean {
    const key = keyAt(at);
    const target = key === null ? undefined : targetOf(key);
    if (key === null || target === undefined) return false;
    if (target.kind === 'record' || target.kind === 'converted')
      return editor.blocks.focusText(key, language ?? blocks?.lead ?? required());
    if (target.kind === 'file') return editor.blocks.focusSlot(key, language, 'afar');
    return editor.blocks.focusBlock(key);
  }

  return {
    element: root,
    show,
    reveal(place, text, language) {
      selected = pageKey(place);
      show();
      const key = keyWhere((target) => target.kind === 'record' && (text === null || target.text === text));
      if (key === null || !editor.blocks.focusText(key, language)) list.focusCurrent();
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
      // A converted page's block of the second language is its paragraph beside the first's.
      const lead = blocks?.lead ?? null;
      const landed =
        row !== undefined && 'converted' in row.page && block.language !== null && block.language !== lead
          ? focusCell(block.language, block.at)
          : focusBlock(block.at, block.language);
      if (!landed) list.focusCurrent();
    },
    showFiles() {
      const row = current();
      if (row !== undefined) editor.show(editorView(row));
      book.played();
    },
    nameOf,
    refused(place) {
      const row = current();
      if (row === undefined || row.subMap !== place.subMap || row.id !== place.page) return;
      editor.show(editorView(row));
      const key = place.adds ? PENDING_KEY : keyAt(place.at);
      if (key !== null) editor.blocks.focusRefusal(key, place.language);
    },
    revealFile(use) {
      selected = pageKey({ subMap: use.subMap, id: use.page });
      show();
      const page = current()?.page;
      const at = page === undefined ? null : fileBlockAt(page, use, blocks?.lead ?? null);
      const key = at === null ? null : keyAt(at);
      const landed =
        key !== null &&
        (targetOf(key)?.kind === 'file'
          ? editor.blocks.focusSlot(key, use.language, 'afar')
          : editor.blocks.focusBlock(key));
      if (!landed) list.focusCurrent();
    },
    dialog: () => dialog,
    returned() {
      left?.focus();
      left = null;
    },
    dispose() {
      dialog?.close();
      sized?.disconnect();
      if (typingTimer !== null) clearTimeout(typingTimer);
      book.dispose();
    },
  };
}
