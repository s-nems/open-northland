import type { Language } from '@open-northland/data';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { showStored } from '../../../controls/stored-text.js';
import { textField } from '../field-pair.js';
import type { FileWordsContext } from '../files/words.js';
import { createAbsentLines } from './absent-lines.js';
import type { SheetView } from './sheet/rows.js';
import { createSheet, type Sheet, type SheetEvents } from './sheet/sheet.js';
import { createSheetToolbar, type ToolbarEvents } from './sheet/toolbar.js';
import { toolbarView } from './sheet/tools.js';

type TextsWords = EditorMessages['texts'];

/** The longest page name the editor offers, an editor design value (MAP-FORMAT.md "Briefing
 *  document"); the format holds longer ones. */
const OFFERED_LABEL_CHARS = 64;

/** A rule that shows the page, as a link reads. */
export interface PageUseView {
  /** The rule, which keeps its link while the page shows. */
  readonly rule: string;
  readonly text: string;
}

export interface PageEditorView {
  readonly label: string;
  readonly sheet: SheetView;
  /** The row whose place the armed map waits for, null while it waits for none of this page's. */
  readonly picking: string | null;
  readonly uses: readonly PageUseView[];
}

export interface PageEditorEvents {
  rename(value: string): void;
  delete(): void;
  /** What the sheet asks for; the editor itself answers what follows the caret. */
  readonly sheet: Omit<SheetEvents, 'active' | 'keeps'>;
  readonly toolbar: ToolbarEvents;
  /** Give the page `language` with the layout it holds in `from` and no words yet. */
  startTranslation(language: Language, from: Language): void;
  /** Open `rule` at its line that shows the page; `from` is the link the keyboard returns to. */
  openUse(rule: string, from: HTMLElement): void;
}

export interface PageEditor {
  readonly element: HTMLElement;
  /** The page's sheet, which the tab puts the keyboard in. */
  readonly sheet: Sheet;
  show(view: PageEditorView): void;
  /** Put the keyboard in the name, its words selected. */
  focusName(): void;
  /** Put the keyboard on the link of the first rule that shows the page; false without one. */
  focusUse(): boolean;
}

/**
 * The open page of „Odprawy”: its name over „Usuń”, one toolbar, the sheet the author types into, and
 * under it the rules that show the page. The name commits when it is left.
 */
export function createPageEditor(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  localeTag: string,
  events: PageEditorEvents,
): PageEditor {
  const own = words.pages;
  const root = element('section', 'editor-pages__form');
  const note = (text: string): HTMLElement => {
    const node = noteLine(text);
    return node;
  };

  let shown: PageEditorView | null = null;
  const head = element('header', 'editor-pages__head');
  // Under the name after it was emptied, that a page needs one; what it is for is its tip.
  const nameNote = note(own.nameEmpty);
  nameNote.classList.add('editor-pages__namenote');
  const sayName = (refused: boolean): void => {
    setHidden(nameNote, !refused);
  };
  sayName(false);
  const { control: name } = textField(
    quietTextField(element('input', 'editor-pages__name-field editor-maptext')),
    words,
    OFFERED_LABEL_CHARS,
    () => shown?.label ?? '',
    (value) => {
      const refused = value.trim() === '';
      sayName(refused);
      if (!refused) events.rename(value);
    },
  );
  name.addEventListener('input', () => sayName(false));
  setAttribute(name, 'aria-label', own.name);
  setTip(name, own.nameTip);
  const remove = button('on-button');
  write(remove, own.delete);
  setTip(remove, own.deleteTip);
  remove.addEventListener('click', () => events.delete());
  head.append(name, remove);

  const toolbar = createSheetToolbar(own.sheet, events.toolbar);
  const showTools = (): void => {
    if (shown === null) return;
    toolbar.show(toolbarView(own.sheet, names, shown.sheet, sheet.acted(), sheet.centredLeft()));
  };
  const sheet = createSheet(words, names, files, localeTag, {
    ...events.sheet,
    active: showTools,
    keeps: (target) => target instanceof Node && toolbar.element.contains(target),
  });
  sheet.element.addEventListener('keydown', (event) => {
    if (toolbar.key(event)) event.preventDefault();
  });
  const laid = note('');
  laid.classList.add('editor-pages__laid');
  const absent = createAbsentLines(words, names, (language, from) => events.startTranslation(language, from));

  const uses = element('ul', 'editor-pages__uses');
  const usesNone = note(own.usesNone);
  const usedBy = element('section', 'editor-pages__usedby');
  const usesHead = element('h3', 'on-section');
  write(usesHead, own.uses);
  usedBy.append(usesHead, uses, usesNone);
  // Beside a single sheet where the tab has the room, else under it.
  const body = element('div', 'editor-pages__body');
  body.append(sheet.element, usedBy);
  root.append(head, nameNote, toolbar.element, laid, absent.element, body);

  /** Each rule's link, kept while the page shows it, so a commit never replaces a link being pressed. */
  const links = new Map<string, { readonly item: HTMLElement; readonly link: HTMLButtonElement }>();
  const linkOf = (rule: string) => {
    const known = links.get(rule);
    if (known !== undefined) return known;
    const item = element('li', '');
    const link = button('editor-pages__use editor-maptext');
    link.addEventListener('click', () => events.openUse(rule, link));
    item.append(link);
    const made = { item, link };
    links.set(rule, made);
    return made;
  };
  const showUses = (view: PageEditorView): void => {
    setHidden(usesNone, view.uses.length > 0);
    const items = view.uses.map((use) => {
      const { item, link } = linkOf(use.rule);
      write(link, use.text);
      setTip(link, own.openRule);
      return item;
    });
    const shownRules = new Set(view.uses.map((use) => use.rule));
    for (const rule of links.keys()) if (!shownRules.has(rule)) links.delete(rule);
    setChildren(uses, items);
  };

  return {
    element: root,
    sheet,
    show(view) {
      if (shown?.label !== view.label) sayName(false);
      shown = view;
      showStored(name, view.label);
      setHidden(laid, view.sheet.note === null);
      write(laid, view.sheet.note ?? '');
      absent.show(view.sheet.absent);
      setHidden(toolbar.element, !view.sheet.editable);
      setHidden(sheet.element, !view.sheet.editable);
      sheet.show(view.sheet, view.uses.length > 0, view.picking);
      showTools();
      showUses(view);
    },
    focusName() {
      name.focus();
      name.select();
    },
    focusUse() {
      const [first] = links.values();
      first?.link.focus();
      return first !== undefined;
    },
  };
}
