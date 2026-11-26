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
import { formatMessage } from '../../../../../i18n/index.js';
import { createFieldPair, type PairView, showValue, textField } from '../field-pair.js';

type TextsWords = EditorMessages['texts'];

/** The longest page name and title the editor offers, editor design values (FORMAT.md "Briefing
 *  document", UI.md "Tab „Odprawy”"); the format holds longer ones. */
const OFFERED_LABEL_CHARS = 64;
const OFFERED_PAGE_TITLE_CHARS = 60;
/** Lines the page's text opens with, an editor design value. */
const BODY_ROWS = 7;

/** A text of an editor page. */
export type PagePart = 'title' | 'body';

/** A rule that shows the page, as a link reads. */
export interface PageUseView {
  /** The rule, which keeps its link while the page shows. */
  readonly rule: string;
  readonly text: string;
  /** The Rules stage opens it; a sub-map's rule leads nowhere while that stage shows the main map. */
  readonly leads: boolean;
}

export interface PageEditorView {
  readonly label: string;
  /** Made in the editor; a converted page is shown as it is. */
  readonly editable: boolean;
  /** The page's title and text with their translations; null where the page holds none. */
  readonly title: PairView | null;
  readonly body: PairView | null;
  readonly picture: string;
  /** Each shown language with whether the page holds a recording in it. */
  readonly voices: readonly { readonly language: string; readonly text: string }[];
  readonly uses: readonly PageUseView[];
}

export interface PageEditorEvents {
  rename(value: string): void;
  delete(): void;
  /** Bring the preview into view. */
  preview(): void;
  replace(): void;
  text(part: PagePart, language: Language, value: string): void;
  /** Open `rule` at its line that shows the page; `from` is the link the keyboard returns to. */
  openUse(rule: string, from: HTMLElement): void;
}

export interface PageEditor {
  readonly element: HTMLElement;
  show(view: PageEditorView): void;
  /** Put the keyboard in the name, its words selected. */
  focusName(): void;
  /** Put the keyboard on the field of `part` in `language`. */
  focusText(part: PagePart, language: Language): void;
  /** Offer „Podgląd” beside the name while the preview is out of view. */
  offerPreview(offered: boolean): void;
}

/**
 * The open page of „Odprawy” (UI.md "Tab „Odprawy”"): its name over „Usuń”, then for a page made in
 * the editor its title and text beside their translations, its picture and recordings; for a converted
 * page the note that it keeps its own layout and „Zastąp stroną edytora”; then the rules that show it.
 * A field commits when it is left.
 */
export function createPageEditor(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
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
  const mark = element('i', 'editor-pages__mark');
  // Under the name, what it is for; after an emptied name, that a page needs one. A line rather than a
  // tip, which would cover the title's language tag beneath.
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
  const jump = button('on-button editor-pages__jump');
  write(jump, own.previewJump);
  setTip(jump, own.previewJumpTip);
  jump.addEventListener('click', () => events.preview());
  setHidden(jump, true);
  head.append(mark, name, jump, remove);

  const pair = (part: PagePart, caption: string, rows: number | null, max: number | null) =>
    createFieldPair({
      words,
      names,
      caption,
      kind: part === 'title' ? words.kinds.pageTitle : words.kinds.pageText,
      rows,
      max,
      commit: (language, value) => events.text(part, language, value),
    });
  const title = pair(
    'title',
    formatMessage(own.title, { count: OFFERED_PAGE_TITLE_CHARS }),
    null,
    OFFERED_PAGE_TITLE_CHARS,
  );
  const body = pair('body', own.body, BODY_ROWS, null);
  body.fields[0].placeholder = own.bodyPlaceholder;
  const picture = element('p', 'editor-pages__line');
  const voices = element('div', 'editor-pages__voices');
  const made = element('div', 'editor-pages__made');
  made.append(
    title.root,
    body.root,
    heading(own.picture),
    picture,
    note(own.pictureLater),
    heading(own.voice),
    voices,
    note(own.voiceNote),
  );

  const converted = element('div', 'editor-pages__converted');
  const replace = button('on-button');
  write(replace, own.replace);
  replace.addEventListener('click', () => events.replace());
  const callout = note(own.convertedNote);
  callout.classList.add('editor-pages__callout');
  converted.append(callout, replace, note(own.replaceNote));

  const uses = element('ul', 'editor-pages__uses');
  const usesNone = note(own.usesNone);
  root.append(head, nameNote, made, converted, heading(own.uses), uses, usesNone);

  /** Each rule's link, kept while the page shows it, so a commit never replaces a link being pressed. */
  const links = new Map<string, { readonly item: HTMLElement; readonly link: HTMLButtonElement }>();
  let leading = new Set<string>();
  const linkOf = (rule: string) => {
    const known = links.get(rule);
    if (known !== undefined) return known;
    const item = element('li', '');
    const link = button('editor-pages__use editor-maptext');
    link.addEventListener('click', () => {
      if (leading.has(rule)) events.openUse(rule, link);
    });
    item.append(link);
    const made = { item, link };
    links.set(rule, made);
    return made;
  };
  const showUses = (view: PageEditorView): void => {
    setHidden(usesNone, view.uses.length > 0);
    leading = new Set(view.uses.filter((use) => use.leads).map((use) => use.rule));
    const items = view.uses.map((use) => {
      const { item, link } = linkOf(use.rule);
      write(link, use.text);
      setTip(link, use.leads ? own.openRule : own.subMapRule);
      setAttribute(link, 'aria-disabled', String(!use.leads));
      return item;
    });
    const shownRules = new Set(view.uses.map((use) => use.rule));
    for (const rule of links.keys()) if (!shownRules.has(rule)) links.delete(rule);
    setChildren(uses, items);
  };

  return {
    element: root,
    show(view) {
      if (shown?.label !== view.label) sayName(false);
      shown = view;
      showValue(name, view.label);
      name.readOnly = !view.editable;
      setHidden(made, !view.editable);
      setHidden(converted, view.editable);
      setHidden(title.root, view.title === null);
      if (view.title !== null) title.show(view.title);
      setHidden(body.root, view.body === null);
      if (view.body !== null) body.show(view.body);
      write(picture, view.picture);
      voices.replaceChildren(
        ...view.voices.map(({ language, text }) => {
          const row = element('p', 'editor-pages__voice');
          const tag = element('span', 'editor-texts__tag');
          write(tag, language);
          const state = element('span', '');
          write(state, text);
          row.append(tag, state);
          return row;
        }),
      );
      showUses(view);
    },
    focusName() {
      name.focus();
      name.select();
    },
    offerPreview(offered) {
      setHidden(jump, !offered);
    },
    focusText(part, language) {
      (part === 'title' ? title : body).focus(language);
    },
  };
}
