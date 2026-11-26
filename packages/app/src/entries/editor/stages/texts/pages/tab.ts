import { briefingVoiceKey, callbackVoice, type Language } from '@open-northland/data';
import {
  type AssetId,
  type BriefingDocument,
  convertedPictureAsset,
  editorPageClips,
  type Page,
  type PageSources,
  type RuleId,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import {
  addPage,
  convertedReplacement,
  deletePage,
  hasMadeUpLabel,
  type MapTextEntry,
  type MapTexts,
  pageFiles,
  renamePage,
  replaceConvertedPage,
  setConvertedText,
  setPagePicture,
  setPageVoice,
  type TextEdit,
  type TextWords,
} from '@open-northland/editor/texts';
import { voiceRecordings } from '../../../../../content/map-source/briefing-voices.js';
import { type MissionPage, pageText } from '../../../../../game/map/mission-brief.js';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { hasHiddenCharacters, shownMapText } from '../../../shell/map-text.js';
import { notBuiltCard } from '../../../shell/panels.js';
import type { ToastAction } from '../../../shell/toast.js';
import type { PairView } from '../field-pair.js';
import type { PageFiles } from '../files/panel.js';
import type { PageSlotPlace } from '../files/session.js';
import { placeText } from '../row-words.js';
import { placeKey } from '../rows.js';
import type { StaleMarks } from '../stale.js';
import { createPageBook, type PageBookView } from './book.js';
import { type PageChange, pageChange, seenPages } from './changes.js';
import { convertedView } from './converted.js';
import { openPageDeleteDialog } from './delete-dialog.js';
import { createPageEditor, type PageEditorView, type PageFilesView, type PagePart } from './editor.js';
import { createPageList, type PageListRow } from './list.js';
import { openPageReplaceDialog } from './replace-dialog.js';
import {
  type PagePlace,
  type PageRow,
  type PageUse,
  pageKey,
  pageRows,
  pageTexts,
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
  /** Open rule `rule` of the main map at `line`, leaving the trail `trail` back here. */
  readonly openRule: (rule: RuleId, line: RuleLineAt, trail: string) => void;
  readonly toast: (text: string, action?: ToastAction) => void;
  readonly undo: () => void;
  /** The map's files the page's slots and its preview take. */
  readonly files: PageFiles;
}

export interface PagesTab {
  readonly element: HTMLElement;
  /** Draw the tab from the map as it stands. */
  show(): void;
  /** Open page `place`, the keyboard on the field of `part` in `language`. */
  reveal(place: PagePlace, part: PagePart, language: Language): void;
  /** Take the documents the map holds now as the ones a later change is told against. */
  remember(): void;
  /** What the documents' change since {@link remember} did to the pages; null when no page changed. */
  changed(): PageChange | null;
  /** Open the page `change` touched, the keyboard on the text or the slot it wrote or else on its row. */
  open(change: PageChange): void;
  /** Draw the open page's file slots alone, as the uploads and the player stand. */
  showFiles(): void;
  /** How page `place` is named where the author reads it: its label, and after a label the
   *  conversion made up the first rule that shows the page. */
  nameOf(place: PagePlace): string;
  /** An upload into `place` was refused: the keyboard goes to the refusal while its page is open. */
  refused(place: PageSlotPlace): void;
  /** Open the page of `place`, the keyboard on its slot, or on its row where no slot shows. */
  revealFile(place: PageSlotPlace): void;
  /** The dialog that is open, which takes the keys. */
  dialog(): EditorDialog | null;
  /** Back from a rule a link led to: the keyboard returns to the link. */
  returned(): void;
  dispose(): void;
}

const EMPTY_PAGE: MissionPage = { title: '', blocks: [], lang: null };

/**
 * The tab „Odprawy” (UI.md "Tab „Odprawy”"): the pages of the main map and then of each sub-map in a
 * list, the open one beside it with its preview in the game's mission book. Every edit is one undo step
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
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, deps.localeTag), { count });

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
  let rows: readonly PageRow[] = [];
  let dialog: EditorDialog | null = null;
  /** The link the keyboard left for the rule it opened. */
  let left: HTMLElement | null = null;
  /** The documents a later undo or redo is told against. */
  let seen = seenPages(model);

  const root = element('div', 'editor-pages');
  const list = createPageList(own, words.rules.list.recipesNotBuilt, {
    pick(key) {
      selected = key;
      show();
    },
    add,
  });
  const detail = element('div', 'editor-pages__detail');
  const page = element('article', 'editor-pages__page');
  const editor = createPageEditor(words.texts, names, deps.files.context, {
    rename,
    delete: remove,
    preview: () => book.element.scrollIntoView({ block: 'start' }),
    replace,
    paragraph(language, block, value) {
      const row = current();
      const edit =
        row === undefined ? null : setConvertedText(model, row.subMap, row.id, language, block, value);
      if (edit !== null) deps.commit(edit);
    },
    text(part, language, value) {
      const row = current();
      const text = row === undefined ? undefined : pageTexts(row.page)[part];
      if (row === undefined || text === undefined) return;
      const entry = texts.entryOf({ kind: 'record', subMap: row.subMap, text });
      if (entry !== undefined) deps.commitText(entry, language, value);
    },
    openUse(rule, link) {
      const row = current();
      const use = row?.uses.find((each) => each.rule === rule);
      if (row === undefined || use === undefined || row.subMap !== null) return;
      left = link;
      const trail = formatMessage(words.texts.where.page, { label: shownMapText(row.page.label) });
      deps.openRule(use.rule, { list: use.list, index: use.index }, trail);
    },
    files: {
      pick(language, id) {
        const row = current();
        if (row === undefined) return;
        const held = pageFiles(row.page);
        const before = language === null ? held.picture : held.voices[language];
        // The recording the slot gave up stops playing.
        if (before !== id && before !== undefined && deps.files.media.current === before)
          deps.files.media.stop();
        const place = slotPlace(row, language);
        const name = deps.files.pickName(place, id);
        const edit =
          language === null
            ? setPagePicture(model, row.subMap, row.id, id, name)
            : setPageVoice(model, row.subMap, row.id, language, id, name);
        if (edit === null) return;
        deps.commit(edit);
        deps.files.dismiss(place);
      },
      upload(language, file) {
        const row = current();
        if (row !== undefined) deps.files.upload(file, slotPlace(row, language));
      },
      dismiss(language) {
        const row = current();
        if (row !== undefined) deps.files.dismiss(slotPlace(row, language));
        editor.focusFile(language, 'near');
      },
      toggle: (id) => deps.files.media.toggle(id),
    },
  });
  const book = createPageBook(
    own,
    (language) => {
      previewLanguage = language;
      show();
    },
    { media: deps.files.media, pictureUrl },
  );
  page.append(editor.element, book.element);
  // „Podgląd” shows while the preview is scrolled out of the column.
  const inView =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(([seen]) => editor.offerPreview(seen?.isIntersecting === false), {
          root: detail,
        });
  inView?.observe(book.element);
  const empty = element('div', 'editor-pages__empty');
  detail.append(page, empty);
  root.append(list.element, detail);

  const current = (): PageRow | undefined => rows.find((row) => row.key === selected);
  /** Where the preview shows a page's picture file from: the session's bytes of a picture the map
   *  lists, else nowhere. */
  function pictureUrl(file: string): string | null {
    const id = convertedPictureAsset(file);
    const listed = model.meta.assets.some((asset) => asset.id === id && asset.type === 'image/png');
    return listed ? deps.files.media.url(id) : null;
  }
  /** The keyboard on the open page's slot of `language` from afar, or on its row where no slot shows. */
  const landOnFile = (language: Language | null): void => {
    if (current()?.made !== true || !editor.focusFile(language, 'afar')) list.focusCurrent();
  };

  function add(): void {
    const made = addPage(model, null, (number) => formatMessage(own.newLabel, { number }));
    if (made === null) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    selected = pageKey({ subMap: null, id: made.page });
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

  function replace(): void {
    const row = current();
    if (row === undefined || !('converted' in row.page)) return;
    dialog = openPageReplaceDialog({
      words: own.replaceDialog,
      label: row.page.label,
      replacement: convertedReplacement(row.page),
      localeTag: deps.localeTag,
      scale: deps.scale(),
      confirm() {
        const replaced = replaceConvertedPage(model, row.subMap, row.id);
        if (replaced === null) {
          deps.toast(words.shell.noFreeId);
          editor.focusReplace();
          return;
        }
        deps.commit(replaced);
        editor.focusText('title', required());
      },
      closed: () => {
        dialog = null;
      },
    });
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

  /** The label of `page`, and after one the conversion made up the first of the rules `uses` that
   *  show the page. */
  function shownName(briefing: BriefingDocument, page: Page, uses: readonly PageUse[]): string {
    const [first, ...others] = uses;
    if (first === undefined || !hasMadeUpLabel(briefing, page)) return page.label;
    const named = others.length === 0 ? own.usedBy : own.usedByMore;
    return formatMessage(named, { label: page.label, rule: ruleText(first) });
  }

  function nameOf({ subMap, id }: PagePlace): string {
    const scope = subMap === null ? model.main : model.subMaps.get(subMap);
    const held = scope?.briefing.pages.find((each) => each.id === id);
    if (scope === undefined || held === undefined) return '';
    return shownName(scope.briefing, held, pageUses(indexOf(scope), id));
  }

  function pairView(subMap: SubMapId | null, text: TextId | undefined, lines: boolean): PairView | null {
    if (text === undefined) return null;
    const main = required();
    const beside = deps.beside();
    const held: TextWords = texts.entryOf({ kind: 'record', subMap, text })?.words ?? {};
    const key = placeKey({ kind: 'record', subMap, text });
    const table = words.texts.table;
    const stale =
      beside !== null && held[beside] !== undefined && deps.stale.isStale(key, beside, held[main])
        ? { text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[main] }) }
        : null;
    const hidden = [main, beside].some(
      (each) => each !== null && hasHiddenCharacters(held[each] ?? '', { lineBreaks: lines }),
    );
    return { required: main, beside, words: held, stale, hidden };
  }

  function editorView(row: PageRow): PageEditorView {
    const { title, body } = pageTexts(row.page);
    return {
      label: row.page.label,
      converted: 'converted' in row.page ? convertedView(row.page, required(), deps.beside()) : null,
      title: pairView(row.subMap, title, false),
      body: pairView(row.subMap, body, true),
      files: filesView(row),
      uses: row.uses.map((use) => ({ rule: use.rule, text: useText(use), leads: row.subMap === null })),
    };
  }

  /** The page's picture slot, and a recording slot for the required language and the one beside it. */
  function filesView(row: PageRow): PageFilesView {
    const { picture, voices } = pageFiles(row.page);
    const shown = [required(), deps.beside()].filter((language) => language !== null);
    return {
      picture: deps.files.view(picture ?? null, slotPlace(row, null)),
      voices: shown.map((language) => ({
        language,
        slot: deps.files.view(voices[language] ?? null, slotPlace(row, language)),
      })),
    };
  }

  function bookView(row: PageRow): PageBookView {
    const main = required();
    const beside = deps.beside();
    if (previewLanguage !== main && previewLanguage !== beside) previewLanguage = main;
    const shown = previewLanguage ?? main;
    const scope = scopeOf(model, row.subMap);
    const { clips, recordings } = voicingOf(scope.briefing);
    const read = pageText(row.page, { strings: scope.strings, assets: model.meta.assets, clips }, shown);
    const blocks = read?.blocks ?? [];
    const spoken = blocks.flatMap((block) => {
      const voice = block.kind === 'callback' ? callbackVoice(read?.lang ?? null, block.args) : null;
      const asset = voice === null ? undefined : recordings.get(briefingVoiceKey(voice));
      return asset === undefined ? [] : [asset];
    });
    const voiceMissing = spoken.some((asset) => deps.files.media.url(asset) === null);
    const pictureMissing = blocks.some(
      (block) => block.kind === 'picture' && pictureUrl(block.file) === null,
    );
    const texted = blocks.some((block) => block.kind === 'text' && block.style === 'body');
    // A text written in some language of the map but not the one shown reads in another, as for a player.
    const fallsBack = Object.values(pageTexts(row.page)).some((id) => {
      const held = scope.strings.texts[id];
      return held !== undefined && Object.keys(held).length > 0 && held[shown] === undefined;
    });
    const shownIn = read?.lang ?? main;
    const gaps = [
      ...(row.made && !texted ? [own.emptyText] : []),
      ...(fallsBack && shownIn !== shown
        ? [
            formatMessage(own.fallbackShown, {
              missing: words.texts.inLanguage[shown],
              shown: words.texts.inLanguage[shownIn],
            }),
          ]
        : []),
      ...(pictureMissing ? [own.pictureMissing] : []),
      ...(voiceMissing ? [own.voiceMissing] : []),
    ];
    // A page that speaks in some language says whether it speaks in the one it reads in.
    const voicedSomewhere =
      'layout' in row.page
        ? Object.keys(pageFiles(row.page).voices).length > 0
        : Object.keys(row.page.voices ?? {}).length > 0;
    const inLanguage = words.texts.inLanguage[shownIn];
    const voiceLine =
      spoken.length > 0
        ? voiceMissing
          ? []
          : [formatMessage(own.voiceShown, { inLanguage })]
        : voicedSomewhere
          ? [formatMessage(own.voiceSilent, { inLanguage })]
          : [];
    const notes = [row.made ? own.previewNote : own.convertedPreview, ...voiceLine];
    return {
      key: row.key,
      mission: localizedMapText(model.meta.title, shown) ?? '',
      page: read === null ? EMPTY_PAGE : { title: '', ...read },
      recordings,
      languages: {
        required: { language: main, name: names[main] },
        beside: beside === null ? null : { language: beside, name: names[beside] },
        shown,
      },
      gaps,
      notes,
    };
  }

  function listRows(): PageListRow[] {
    const beside = deps.beside();
    return rows.map((row, at) => ({
      key: row.key,
      label: shownName(scopeOf(model, row.subMap).briefing, row.page, row.uses),
      state: !row.made
        ? own.converted
        : row.missing && beside !== null
          ? formatMessage(own.missing, { language: names[beside] })
          : own.made,
      rules: row.uses.length === 0 ? own.noRules : counted(own.rules, row.uses.length),
      heading:
        row.subMap !== null && rows[at - 1]?.subMap !== row.subMap
          ? placeText({ kind: 'subMap', subMap: row.subMap }, null, model, words.texts)
          : null,
    }));
  }

  function slotPlace(row: PageRow, language: Language | null): PageSlotPlace {
    return { kind: 'page', subMap: row.subMap, page: row.id, language };
  }

  function showEmpty(): void {
    const skirmish = model.meta.kind === 'skirmish';
    const { card } = notBuiltCard(own.empty.title, skirmish ? own.empty.skirmish : own.empty.scenario);
    const buttons = element('p', 'editor-note');
    write(buttons, own.empty.buttons);
    empty.replaceChildren(card, ...(skirmish ? [] : [buttons]));
  }

  function show(): void {
    rows = pageRows(model, texts, indexOf, required(), deps.beside());
    if (current() === undefined) selected = rows[0]?.key ?? null;
    list.show(listRows(), selected);
    const row = current();
    setHidden(page, row === undefined);
    setHidden(empty, row !== undefined);
    if (row === undefined) {
      showEmpty();
      return;
    }
    editor.show(editorView(row));
    book.show(bookView(row));
  }

  return {
    element: root,
    show,
    reveal(place, part, language) {
      selected = pageKey(place);
      show();
      // A converted page holds no title or text of the editor's layout: its row takes the keyboard.
      if (current()?.made === true) editor.focusText(part, language);
      else list.focusCurrent();
    },
    remember() {
      seen = seenPages(model);
    },
    changed: () => pageChange(seen, model),
    open(change) {
      selected = change.place === null ? null : pageKey(change.place);
      show();
      if (change.file !== undefined) landOnFile(change.file.language);
      else if (change.paragraph !== undefined) {
        const { language, block } = change.paragraph;
        if (!editor.focusParagraph(language, block)) list.focusCurrent();
      } else if (change.text === undefined) list.focusCurrent();
      else editor.focusText(change.text.part, change.text.language ?? required());
    },
    showFiles() {
      const row = current();
      if (row?.made === true) editor.showFiles(filesView(row));
      book.played();
    },
    nameOf,
    refused(place) {
      const row = current();
      if (row?.made !== true || row.subMap !== place.subMap || row.id !== place.page) return;
      editor.showFiles(filesView(row));
      editor.focusRefusal(place.language);
    },
    revealFile(place) {
      selected = pageKey({ subMap: place.subMap, id: place.page });
      show();
      landOnFile(place.language);
    },
    dialog: () => dialog,
    returned() {
      left?.focus();
      left = null;
    },
    dispose() {
      dialog?.close();
      inView?.disconnect();
      book.dispose();
    },
  };
}
