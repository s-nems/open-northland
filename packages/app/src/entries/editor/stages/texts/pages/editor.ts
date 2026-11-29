import type { Language } from '@open-northland/data';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { showStored } from '../../../shell/stored-text.js';
import { textField } from '../field-pair.js';
import type { FileWordsContext } from '../files/words.js';
import { type BlockList, type BlockListEvents, type BlockListView, createBlockList } from './block-list.js';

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
  readonly blocks: BlockListView;
  readonly uses: readonly PageUseView[];
}

export interface PageEditorEvents {
  rename(value: string): void;
  delete(): void;
  /** Show the preview beside the form in place of the page list, or the list again. */
  preview(): void;
  /** What the page's blocks ask for. */
  readonly blocks: BlockListEvents;
  /** Open `rule` at its line that shows the page; `from` is the link the keyboard returns to. */
  openUse(rule: string, from: HTMLElement): void;
}

export interface PageEditor {
  /** The name and the blocks of the page. */
  readonly element: HTMLElement;
  /** The page's blocks, which the tab puts the keyboard in. */
  readonly blocks: BlockList;
  /** The rules that show the page, which the tab places under the preview. */
  readonly usedBy: HTMLElement;
  show(view: PageEditorView): void;
  /** Put the keyboard in the name, its words selected. */
  focusName(): void;
  /** Offer the book-beside button by the name while the preview stands under the form, pressed while it
   *  stands beside it in place of the page list. */
  offerPreview(offered: boolean, beside: boolean): void;
  /** Put the keyboard on the book-beside button. */
  focusPreview(): void;
}

/**
 * The open page of „Odprawy”: its name over „Usuń”, then its blocks in book order. The rules that show
 * the page stand apart, in `usedBy`. A field commits when it is left.
 */
export function createPageEditor(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  events: PageEditorEvents,
): PageEditor {
  const own = words.pages;
  const root = element('section', 'editor-pages__form');
  const heading = (text: string): HTMLElement => {
    const node = element('h3', 'on-section');
    write(node, text);
    return node;
  };
  const note = (text: string): HTMLElement => {
    const node = element('p', 'editor-note');
    write(node, text);
    return node;
  };

  let shown: PageEditorView | null = null;
  const head = element('header', 'editor-pages__head');
  // Under the name, what it is for; after an emptied name, that a page needs one. A line rather than a
  // tip, which would cover the blocks beneath.
  const nameNote = note(own.nameTip);
  nameNote.classList.add('editor-pages__namenote');
  const sayName = (refused: boolean): void => {
    write(nameNote, refused ? own.nameEmpty : own.nameTip);
    nameNote.dataset.refused = String(refused);
  };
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
  setAttribute(name, 'aria-description', own.nameTip);
  const remove = button('on-button');
  write(remove, own.delete);
  setTip(remove, own.deleteTip);
  remove.addEventListener('click', () => events.delete());
  const jump = button('on-button editor-pages__jump', SHELL_GLYPH.bookBeside);
  setAttribute(jump, 'aria-label', own.previewJump);
  setTip(jump, own.previewJumpTip);
  jump.addEventListener('click', () => events.preview());
  setHidden(jump, true);
  head.append(name, jump, remove);

  const blocks = createBlockList(words, names, files, events.blocks);

  const uses = element('ul', 'editor-pages__uses');
  const usesNone = note(own.usesNone);
  // The rules that show the page stand under the preview, so the form leads straight into the book.
  const usedBy = element('section', 'editor-pages__usedby');
  usedBy.append(heading(own.uses), uses, usesNone);
  root.append(head, nameNote, blocks.element);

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
    blocks,
    usedBy,
    show(view) {
      if (shown?.label !== view.label) sayName(false);
      shown = view;
      showStored(name, view.label);
      blocks.show(view.blocks);
      showUses(view);
    },
    focusName() {
      name.focus();
      name.select();
    },
    offerPreview(offered, beside) {
      setHidden(jump, !offered);
      setAttribute(jump, 'aria-pressed', String(beside));
      setTip(jump, beside ? own.previewList : own.previewJumpTip);
    },
    focusPreview: () => jump.focus(),
  };
}
