import type { Language } from '@open-northland/data';
import type { AssetId } from '@open-northland/data/map-format';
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
import { hasHiddenCharacters } from '../../../shell/map-text.js';
import { showStored } from '../../../shell/stored-text.js';
import { createFieldPair, type FieldPair, type PairView, textField } from '../field-pair.js';
import { createFileSlot, type FileSlot, type FileSlotView } from '../files/slot.js';
import type { FileWordsContext } from '../files/words.js';
import type { ConvertedRow, ConvertedView } from './converted.js';

type TextsWords = EditorMessages['texts'];

/** The longest page name and title the editor offers, editor design values (FORMAT.md "Briefing
 *  document", UI.md "Tab „Odprawy”"); the format holds longer ones. */
const OFFERED_LABEL_CHARS = 64;
const OFFERED_PAGE_TITLE_CHARS = 60;
/** Lines the page's text opens with, an editor design value. */
const BODY_ROWS = 7;
/** Lines a paragraph of a converted page opens with before it grows with its text, an editor design
 *  value. */
const PARAGRAPH_ROWS = 2;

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
  /** A converted page's paragraphs and what stands between them; null for a page made in the editor. */
  readonly converted: ConvertedView | null;
  /** The title and text of a page made in the editor with their translations; null where it holds none. */
  readonly title: PairView | null;
  readonly body: PairView | null;
  readonly files: PageFilesView;
  readonly uses: readonly PageUseView[];
}

/** An editor page's picture and recordings as its slots show them. */
export interface PageFilesView {
  readonly picture: FileSlotView;
  /** A recording slot for each shown language. */
  readonly voices: readonly { readonly language: Language; readonly slot: FileSlotView }[];
}

/** What the page's file slots ask for; `language` null is the picture's slot, else the recording's slot
 *  of that language. */
export interface PageFileEvents {
  pick(language: Language | null, id: AssetId | null): void;
  upload(language: Language | null, file: File): void;
  dismiss(language: Language | null): void;
  /** Plays a recording from its start, or holds or resumes the one that plays. */
  toggle(id: AssetId): void;
}

export interface PageEditorEvents {
  rename(value: string): void;
  delete(): void;
  /** Bring the preview into view. */
  preview(): void;
  replace(): void;
  text(part: PagePart, language: Language, value: string): void;
  /** Write the paragraph block `block` of the converted page holds in `language`. */
  paragraph(language: Language, block: number, value: string): void;
  /** Open `rule` at its line that shows the page; `from` is the link the keyboard returns to. */
  openUse(rule: string, from: HTMLElement): void;
  readonly files: PageFileEvents;
}

export interface PageEditor {
  readonly element: HTMLElement;
  show(view: PageEditorView): void;
  /** Put the keyboard in the name, its words selected. */
  focusName(): void;
  /** Put the keyboard on the field of `part` in `language`. */
  focusText(part: PagePart, language: Language): void;
  /** Put the keyboard on the paragraph block `block` of the converted page holds in `language`; false
   *  when the form shows no such paragraph. */
  focusParagraph(language: Language, block: number): boolean;
  /** Put the keyboard on „Zastąp stroną edytora”. */
  focusReplace(): void;
  /** Draw the page's slots alone, as the uploads and the player stand. */
  showFiles(files: PageFilesView): void;
  /** Put the keyboard on the picture's slot, or on the recording's slot of `language`, outlining the
   *  slot for a moment when it lands there from afar; false when that language shows no slot. */
  focusFile(language: Language | null, from: 'near' | 'afar'): boolean;
  /** Put the keyboard on the refusal beside that slot. */
  focusRefusal(language: Language | null): void;
  /** Offer „Podgląd” beside the name while the preview is out of view. */
  offerPreview(offered: boolean): void;
}

/**
 * The open page of „Odprawy” (UI.md "Tab „Odprawy”"): its name over „Usuń”, then for a page made in
 * the editor its title and text beside their translations, the slot of its picture and a recording
 * slot per shown language; for a converted page the note that it keeps its own layout, a field per
 * paragraph beside its translation, with a mark where a picture, a view of the map or a recording
 * stands, and „Zastąp stroną edytora”; then the rules that show it. A field commits when it is left.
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
  const slotEvents = (language: Language | null) => ({
    pick: (id: AssetId | null) => events.files.pick(language, id),
    upload: (file: File) => events.files.upload(language, file),
    dismiss: () => events.files.dismiss(language),
  });
  const picture = createFileSlot(files, { kind: 'picture' }, own.picture, slotEvents(null));
  const voices = element('div', 'editor-pages__voices');
  /** Each language's recording slot, kept while the editor lives so a redraw keeps the keyboard. */
  const voiceSlots = new Map<Language, { readonly row: HTMLElement; readonly slot: FileSlot }>();
  const voiceSlot = (language: Language) => {
    const known = voiceSlots.get(language);
    if (known !== undefined) return known;
    const row = element('div', 'editor-pages__voice');
    const tag = element('span', 'editor-texts__tag');
    write(tag, names[language]);
    const label = formatMessage(own.voiceIn, { language: names[language] });
    const slot = createFileSlot(
      files,
      { kind: 'recording', toggle: (id) => events.files.toggle(id) },
      label,
      slotEvents(language),
    );
    row.append(tag, slot.element);
    const made = { row, slot };
    voiceSlots.set(language, made);
    return made;
  };
  const showFiles = (view: PageFilesView): void => {
    picture.show(view.picture);
    const rows = view.voices.map(({ language, slot }) => {
      const made = voiceSlot(language);
      made.slot.show(slot);
      return made.row;
    });
    setChildren(voices, rows);
  };
  const made = element('div', 'editor-pages__made');
  made.append(title.root, body.root, heading(own.picture), picture.element, heading(own.voice), voices);

  const converted = element('div', 'editor-pages__converted');
  const replace = button('on-button');
  write(replace, own.replace);
  replace.addEventListener('click', () => events.replace());
  const callout = note(own.convertedNote);
  callout.classList.add('editor-pages__callout');
  const paragraphs = element('div', 'editor-pages__paragraphs');
  const absent = note('');
  converted.append(callout, paragraphs, absent, replace, note(own.replaceNote));

  /** A paragraph's fields by its style and its place among the paragraphs of that style, kept while
   *  the editor lives so a redraw keeps the keyboard and what was typed. */
  const paragraphFields = new Map<string, { readonly pair: FieldPair; row: ConvertedRow | null }>();
  const paragraphOf = (style: 'title' | 'body', number: number) => {
    const key = `${style}/${number}`;
    const known = paragraphFields.get(key);
    if (known !== undefined) return known;
    const made: { readonly pair: FieldPair; row: ConvertedRow | null } = {
      row: null,
      pair: createFieldPair({
        words,
        names,
        caption: style === 'title' ? own.paragraphTitle : formatMessage(own.paragraph, { number }),
        kind: style === 'title' ? words.kinds.pageTitle : words.kinds.pageText,
        rows: PARAGRAPH_ROWS,
        max: null,
        commit(language, value) {
          const cells = made.row?.kind === 'paragraph' ? made.row.cells : [];
          const cell = cells.find((each) => each.language === language);
          if (cell !== undefined) events.paragraph(language, cell.block, value);
        },
      }),
    };
    made.pair.root.classList.add('editor-pages__paragraph');
    paragraphFields.set(key, made);
    return made;
  };
  const showConverted = (view: ConvertedView): void => {
    const counts = { title: 0, body: 0 };
    for (const held of paragraphFields.values()) held.row = null;
    const nodes = view.rows.map((row): HTMLElement => {
      if (row.kind === 'mark') {
        const mark = element('p', 'editor-pages__between');
        write(mark, own.marks[row.mark]);
        return mark;
      }
      const held = paragraphOf(row.style, ++counts[row.style]);
      held.row = row;
      const [first, second] = row.cells;
      const texts = Object.fromEntries(row.cells.map((cell) => [cell.language, cell.text]));
      if (first !== undefined) {
        held.pair.show({
          required: first.language,
          beside: second?.language ?? null,
          words: texts,
          stale: null,
          hidden: row.cells.some((cell) => hasHiddenCharacters(cell.text, { lineBreaks: true })),
        });
      }
      return held.pair.root;
    });
    setChildren(paragraphs, nodes);
    setHidden(absent, view.absent.length === 0);
    write(
      absent,
      view.absent
        .map((language) => formatMessage(own.convertedAbsent, { language: names[language] }))
        .join(' '),
    );
  };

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
      showStored(name, view.label);
      setHidden(made, view.converted !== null);
      setHidden(converted, view.converted === null);
      if (view.converted !== null) showConverted(view.converted);
      setHidden(title.root, view.title === null);
      if (view.title !== null) title.show(view.title);
      setHidden(body.root, view.body === null);
      if (view.body !== null) body.show(view.body);
      showFiles(view.files);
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
    focusParagraph(language, block) {
      for (const { pair, row } of paragraphFields.values()) {
        const cells = row?.kind === 'paragraph' ? row.cells : [];
        if (!cells.some((cell) => cell.language === language && cell.block === block)) continue;
        pair.focus(language);
        return true;
      }
      return false;
    },
    focusReplace: () => replace.focus(),
    showFiles,
    focusFile(language, from) {
      const slot = language === null ? picture : voiceSlots.get(language)?.slot;
      if (slot === undefined || !made.contains(slot.element)) return false;
      if (from === 'afar') slot.land();
      else slot.focus();
      return true;
    },
    focusRefusal(language) {
      (language === null ? picture : voiceSlots.get(language)?.slot)?.focusRefusal();
    },
  };
}
