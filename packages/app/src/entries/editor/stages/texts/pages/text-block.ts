import type { HypertextAlign, HypertextColor, Language } from '@open-northland/data';
import type { BlockStyle } from '@open-northland/editor/texts';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { createFieldPair, type PairView } from '../field-pair.js';

type TextsWords = EditorMessages['texts'];
type BlocksWords = TextsWords['pages']['blocks'];

/** Lines a text block's field opens with before it grows with its text, an editor design value. */
const TEXT_ROWS = 2;

/** The alignments the book sets a paragraph in, left first, which a block holds as none. */
const ALIGNS: readonly (HypertextAlign | null)[] = [null, 'center', 'right', 'justify'];
const ALIGN_GLYPHS = {
  left: SHELL_GLYPH.alignLeft,
  center: SHELL_GLYPH.alignCenter,
  right: SHELL_GLYPH.alignRight,
  justify: SHELL_GLYPH.alignJustify,
} as const;
/** A colour the book draws a text in other than its ink, which a block holds as none. The book draws
 *  `dark` and `white` in its ink, and a heading in red or its ink alone. */
type BookColour = Extract<HypertextColor, 'red' | 'dimmed'>;
const BOOK_COLOURS: readonly (BookColour | null)[] = [null, 'red', 'dimmed'];
const COLOURS: Readonly<Record<BlockStyle, readonly (BookColour | null)[]>> = {
  title: [null, 'red'],
  body: BOOK_COLOURS,
};
const bookColour = (color: HypertextColor | null): BookColour | null =>
  color === 'red' || color === 'dimmed' ? color : null;

export interface TextBlockView {
  readonly caption: string;
  readonly style: BlockStyle;
  readonly align: HypertextAlign | null;
  readonly color: HypertextColor | null;
  readonly pair: PairView;
  /** Its style, alignment and colour show and change: false for a paragraph only the second language
   *  holds, which takes words alone. */
  readonly settable: boolean;
  /** What its empty fields say, the required language's and the second one's. */
  readonly empty: { readonly required: string; readonly beside: string };
}

export interface TextBlockEvents {
  style(style: BlockStyle): void;
  align(align: HypertextAlign | null): void;
  color(color: HypertextColor | null): void;
  /** Write the field of `language`; answers why the text was not taken, or null. */
  commit(language: Language, value: string): string | null;
  /** The field of `language` reads `value` now, not written yet. */
  typing(language: Language, value: string): void;
  /** The keyboard came to the field of `language`. */
  focused(language: Language): void;
  /** Esc in a field that holds nothing typed. */
  leave(): void;
}

export interface TextBlock {
  /** Its style, alignment and colour, for the block's head. */
  readonly tools: HTMLElement;
  /** Its field beside the translation's. */
  readonly body: HTMLElement;
  show(view: TextBlockView): void;
  focus(language: Language): void;
}

/** A toggle of a few glyph buttons, the one pressed lit: a choice the head of a text block holds. */
function glyphGroup<Choice>(
  label: string,
  choices: readonly Choice[],
  face: (choice: Choice) => { readonly html: string; readonly tip: string },
  pick: (choice: Choice) => void,
): { readonly element: HTMLElement; show(pressed: Choice, shown: readonly Choice[]): void } {
  const root = element('span', 'editor-pages__toggle');
  root.setAttribute('role', 'group');
  setAttribute(root, 'aria-label', label);
  const buttons = choices.map((choice) => {
    const { html, tip } = face(choice);
    const node = button('editor-pages__toggleoption', html);
    setAttribute(node, 'aria-label', tip);
    setTip(node, tip);
    node.addEventListener('click', () => {
      if (node.getAttribute('aria-pressed') !== 'true') pick(choice);
    });
    root.append(node);
    return { choice, node };
  });
  return {
    element: root,
    show(pressed, shown) {
      for (const { choice, node } of buttons) {
        setAttribute(node, 'aria-pressed', String(choice === pressed));
        setHidden(node, !shown.includes(choice));
      }
    },
  };
}

/**
 * A heading or a paragraph of a page: in its head the style, the alignment of a paragraph and the
 * book's colours as swatches, and beneath a field beside its translation that grows with its text. A
 * text the field does not take stays in it with the reason under it, until it takes one or Esc.
 */
export function createTextBlock(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  events: TextBlockEvents,
): TextBlock {
  const own: BlocksWords = words.pages.blocks;
  const tools = element('span', 'editor-pages__tools');
  const style = createSegmented(['title', 'body'] as const, own.style, (picked) => events.style(picked));
  const align = glyphGroup(
    own.align,
    ALIGNS,
    (choice) => ({
      html: ALIGN_GLYPHS[choice ?? 'left'],
      tip: own.aligns[choice ?? 'left'],
    }),
    (choice) => events.align(choice),
  );
  const colour = glyphGroup(
    own.colour,
    BOOK_COLOURS,
    (choice) => ({
      html: `<span class="editor-pages__swatch" data-colour="${choice ?? 'ink'}"></span>`,
      tip: own.colours[choice ?? 'ink'],
    }),
    (choice) => events.color(choice),
  );
  tools.append(style.element, align.element, colour.element);

  let shown: TextBlockView | null = null;
  const refusal = element('p', 'editor-note editor-pages__refusal');
  refusal.setAttribute('role', 'alert');
  setHidden(refusal, true);
  /** The text a field was refused, which it keeps for the author to mend. */
  let typed: { readonly language: Language; readonly value: string } | null = null;
  const pair = createFieldPair({
    words,
    names,
    caption: '',
    kind: '',
    rows: TEXT_ROWS,
    max: null,
    leave: () => events.leave(),
    commit(language, value) {
      const refused = events.commit(language, value);
      setHidden(refusal, refused === null);
      typed = refused === null ? null : { language, value };
      if (refused === null) return undefined;
      write(refusal, refused);
      return false;
    },
  });
  pair.root.classList.add('editor-pages__text');
  pair.root.append(refusal);
  const languageOf = (target: EventTarget | null): Language | null => {
    if (shown === null) return null;
    const at = target instanceof HTMLTextAreaElement ? pair.fields.indexOf(target) : -1;
    return at === 0 ? shown.pair.required : at === 1 ? shown.pair.beside : null;
  };
  pair.root.addEventListener('focusin', (event) => {
    const language = languageOf(event.target);
    if (language !== null) events.focused(language);
  });
  pair.root.addEventListener('input', (event) => {
    const language = languageOf(event.target);
    if (language !== null && event.target instanceof HTMLTextAreaElement)
      events.typing(language, event.target.value);
  });
  // Esc puts the stored text back, so the text the field was refused and its reason go.
  pair.root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || typed === null) return;
    typed = null;
    setHidden(refusal, true);
  });

  return {
    tools,
    body: pair.root,
    show(view) {
      shown = view;
      setHidden(tools, !view.settable);
      style.update({ title: { label: own.kinds.title }, body: { label: own.kinds.body } }, view.style);
      setHidden(align.element, view.style === 'title');
      align.show(view.align, ALIGNS);
      colour.show(bookColour(view.color), COLOURS[view.style]);
      pair.root.dataset.style = view.style;
      pair.relabel(view.caption, view.caption);
      pair.show(view.pair);
      pair.fields[0].placeholder = view.empty.required;
      pair.fields[1].placeholder = view.empty.beside;
      // A field showStored wrote over keeps the text it was refused.
      const field = typed === null ? undefined : pair.fields[typed.language === view.pair.required ? 0 : 1];
      if (typed !== null && field !== undefined && field.value !== typed.value) field.value = typed.value;
    },
    focus: (language) => pair.focus(language),
  };
}
