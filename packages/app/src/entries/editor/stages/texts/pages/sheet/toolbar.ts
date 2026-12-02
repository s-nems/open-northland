import type { HypertextAlign } from '@open-northland/data';
import { GLYPH } from '../../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../../shell/glyphs.js';

type SheetWords = EditorMessages['texts']['pages']['sheet'];

/** A style the toolbar gives a paragraph. A page's first heading is its title. */
export type StyleChoice = 'heading' | 'solemn' | 'text' | 'speech' | 'signature';
export const STYLE_CHOICES: readonly StyleChoice[] = ['heading', 'solemn', 'text', 'speech', 'signature'];
/** The alignments the book sets a paragraph in, left first, which a block holds as none. */
export type AlignChoice = HypertextAlign | null;
const ALIGNS: readonly AlignChoice[] = [null, 'center', 'right', 'justify'];
/** The inks the book draws a paragraph in, its own first, which a block holds as none. */
export type ColourChoice = 'ink' | 'red' | 'dimmed';
const COLOURS: readonly ColourChoice[] = ['ink', 'red', 'dimmed'];
export type InsertChoice = 'picture' | 'voice' | 'view' | 'move';
const INSERTS: readonly InsertChoice[] = ['picture', 'voice', 'view', 'move'];
const INSERT_GLYPHS = {
  picture: SHELL_GLYPH.picture,
  voice: SHELL_GLYPH.sound,
  view: GLYPH.map,
  move: GLYPH.center,
} as const;

const ALIGN_GLYPHS = {
  left: SHELL_GLYPH.alignLeft,
  center: SHELL_GLYPH.alignCenter,
  right: SHELL_GLYPH.alignRight,
  justify: SHELL_GLYPH.alignJustify,
} as const;
/** The key each alignment answers to with Ctrl and Shift, as text editors have them. */
const ALIGN_KEYS = { left: 'L', center: 'E', right: 'R', justify: 'J' } as const;
/** The digit each style answers to with Ctrl and Alt. */
const STYLE_KEYS: Readonly<Partial<Record<StyleChoice, string>>> = { heading: '1', text: '0' };

/** A control's state: what it shows, and why it is off, null while it is on. */
interface Control<Value> {
  readonly value: Value;
  readonly off: string | null;
}

export interface ToolbarView {
  /** The style of the caret's paragraph; null with the caret in none. */
  readonly style: Control<StyleChoice | null>;
  /** The heading the caret's paragraph is or would be is the page's title. */
  readonly title: boolean;
  /** The styles the paragraph cannot take, each with why. */
  readonly refused: Readonly<Partial<Record<StyleChoice, string>>>;
  readonly align: Control<AlignChoice>;
  readonly colour: Control<ColourChoice>;
  readonly insert: Readonly<Record<InsertChoice, string | null>>;
  /** What the toolbar's quiet line says in place of what the book lacks. */
  readonly note: string | null;
}

export interface ToolbarEvents {
  style(choice: StyleChoice): void;
  align(choice: AlignChoice): void;
  colour(choice: ColourChoice): void;
  insert(choice: InsertChoice): void;
}

export interface SheetToolbar {
  readonly element: HTMLElement;
  show(view: ToolbarView): void;
  /** Answers a shortcut of the sheet; false for a key that is none. */
  key(event: KeyboardEvent): boolean;
}

/**
 * The one toolbar over the sheet, acting on the paragraph the caret is in: its style, its alignment,
 * its ink, and a picture, a recording or a map view put under it. A control the paragraph cannot take
 * is off, its tip saying why. One of its controls stands in the Tab order; the arrows walk the rest.
 */
export function createSheetToolbar(words: SheetWords, events: ToolbarEvents): SheetToolbar {
  const root = element('div', 'editor-sheet__toolbar');
  root.setAttribute('role', 'toolbar');
  setAttribute(root, 'aria-label', words.toolbar);
  setAttribute(root, 'aria-orientation', 'horizontal');
  let shown: ToolbarView | null = null;
  const stops: HTMLElement[] = [];
  const on = (node: HTMLElement): boolean => node.getAttribute('aria-disabled') !== 'true';

  const style = element('select', 'editor-sheet__style');
  setAttribute(style, 'aria-label', words.style);
  const options = STYLE_CHOICES.map((choice) => {
    const option = element('option', '');
    option.value = choice;
    style.append(option);
    return { choice, option };
  });
  style.addEventListener('change', () => {
    const choice = STYLE_CHOICES.find((each) => each === style.value);
    if (choice !== undefined) events.style(choice);
  });
  stops.push(style);

  const group = (label: string): HTMLElement => {
    const box = element('span', 'editor-sheet__group');
    box.setAttribute('role', 'group');
    setAttribute(box, 'aria-label', label);
    return box;
  };
  /** A glyph button that keeps the caret in the sheet when the pointer presses it. */
  const tool = (className: string, html: string, run: () => void): HTMLButtonElement => {
    const node = button(`editor-sheet__tool ${className}`, html);
    node.addEventListener('mousedown', (event) => event.preventDefault());
    node.addEventListener('click', () => {
      if (on(node)) run();
    });
    stops.push(node);
    return node;
  };
  const aligns = group(words.align);
  const alignButtons = ALIGNS.map((choice) => {
    const node = tool('', ALIGN_GLYPHS[choice ?? 'left'], () => events.align(choice));
    aligns.append(node);
    return { choice, node };
  });
  const colours = group(words.colour);
  const colourButtons = COLOURS.map((choice) => {
    const node = tool(
      'editor-sheet__tool--swatch',
      `<span class="editor-sheet__swatch" data-colour="${choice}"></span>`,
      () => events.colour(choice),
    );
    colours.append(node);
    return { choice, node };
  });
  const inserts = group(words.insert);
  const insertButtons = INSERTS.map((choice) => {
    const node = tool('editor-sheet__tool--wide', INSERT_GLYPHS[choice], () => events.insert(choice));
    const said = element('span', '');
    write(said, words.inserts[choice]);
    node.append(said);
    inserts.append(node);
    return { choice, node };
  });
  const note = element('p', 'editor-sheet__note');
  note.setAttribute('role', 'status');
  root.append(style, aligns, colours, inserts, note);

  /** One control stands in the Tab order: the one the keyboard was last on. */
  const rove = (to: HTMLElement): void => {
    for (const stop of stops) stop.tabIndex = stop === to ? 0 : -1;
  };
  rove(style);
  root.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && stops.includes(event.target)) rove(event.target);
  });
  root.addEventListener('keydown', (event) => {
    const at = stops.findIndex((stop) => stop === event.target);
    const to =
      event.key === 'ArrowRight'
        ? stops[at + 1]
        : event.key === 'ArrowLeft'
          ? stops[at - 1]
          : event.key === 'Home'
            ? stops[0]
            : event.key === 'End'
              ? stops.at(-1)
              : undefined;
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    to.focus();
  });

  const keyed = (text: string, keys: string): string => formatMessage(words.keyed, { text, keys });
  /** A control's tip: why it is off, else its name with its shortcut. */
  const tip = (node: HTMLElement, name: string, off: string | null, keys = ''): void => {
    setDisabled(node, off !== null);
    setAttribute(node, 'aria-label', name);
    setTip(node, off ?? (keys === '' ? name : keyed(name, keys)));
  };

  return {
    element: root,
    show(view) {
      shown = view;
      for (const { choice, option } of options) {
        write(option, choice === 'heading' && view.title ? words.styles.title : words.styles[choice]);
        option.disabled = view.refused[choice] !== undefined;
      }
      style.disabled = view.style.off !== null;
      style.value = view.style.value ?? 'text';
      const refusals = Object.values(view.refused);
      setTip(style, view.style.off ?? [words.styleTip, ...refusals].join(' '));
      for (const { choice, node } of alignButtons) {
        const name = choice ?? 'left';
        setAttribute(node, 'aria-pressed', String(view.align.off === null && view.align.value === choice));
        tip(node, words.aligns[name], view.align.off, `Ctrl+Shift+${ALIGN_KEYS[name]}`);
      }
      for (const { choice, node } of colourButtons) {
        setAttribute(node, 'aria-pressed', String(view.colour.off === null && view.colour.value === choice));
        tip(node, words.colours[choice], view.colour.off);
      }
      for (const { choice, node } of insertButtons) tip(node, words.insertTips[choice], view.insert[choice]);
      write(note, view.note ?? words.plain);
      note.dataset.said = String(view.note !== null);
    },
    key(event) {
      if (shown === null || !(event.ctrlKey || event.metaKey)) return false;
      const letter = event.code.startsWith('Key') ? event.code.slice('Key'.length) : '';
      const digit = event.code.startsWith('Digit') ? event.code.slice('Digit'.length) : '';
      if (event.shiftKey && !event.altKey) {
        const align = ALIGNS.find((choice) => ALIGN_KEYS[choice ?? 'left'] === letter);
        if (align === undefined) return false;
        if (shown.align.off === null) events.align(align);
        return true;
      }
      if (!event.altKey || event.shiftKey) return false;
      const choice = STYLE_CHOICES.find((each) => STYLE_KEYS[each] === digit);
      if (choice === undefined) return false;
      if (shown.style.off === null && shown.refused[choice] === undefined) events.style(choice);
      return true;
    },
  };
}
