import type { HypertextAlign, HypertextColor, Language } from '@open-northland/data';
import { type AssetId, MAX_BLANK_LINES } from '@open-northland/data/map-format';
import type { BlockStyle } from '@open-northland/editor/texts';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { MOVE_ARROWS } from '../../../shell/glyphs.js';
import { createFileSlot, type FileSlot, type FileSlotView } from '../files/slot.js';
import type { FileWordsContext } from '../files/words.js';
import { type AbsentLanguage, createAbsentLines } from './absent-lines.js';
import { type AddedBlock, type BlockAdder, createBlockAdder } from './block-adder.js';
import { createTextBlock, type TextBlock, type TextBlockView } from './text-block.js';

type TextsWords = EditorMessages['texts'];

/** What a block of the open page shows. */
export type BlockView =
  | ({ readonly kind: 'text' } & TextBlockView)
  | { readonly kind: 'picture'; readonly slot: FileSlotView }
  /** A recording slot for each shown language. */
  | {
      readonly kind: 'voice';
      readonly slots: readonly { readonly language: Language; readonly slot: FileSlotView }[];
    }
  | { readonly kind: 'blank'; readonly lines: number }
  /** A block of a converted page the editor moves and removes and does not change: its kind, what it
   *  does, and the map's file it plays, which its link opens in „Pliki”. */
  | {
      readonly kind: 'fixed';
      readonly caption: string;
      readonly text: string;
      readonly file: AssetId | null;
    };

/** A block of the open page as its list shows it, top down in book order. */
export interface BlockRow {
  /** Which block it is, kept across draws so a redraw keeps the keyboard in its fields. */
  readonly key: string;
  /** Its place among the page's blocks; null for a paragraph only the second language holds, which
   *  the controls do not move. */
  readonly at: number | null;
  /** A picture or a recording waiting for its file, which goes with „Usuń”. */
  readonly pending: boolean;
  readonly view: BlockView;
}

export interface BlockListView {
  readonly rows: readonly BlockRow[];
  /** How many blocks the page holds: the last „+” adds at that place. */
  readonly length: number;
  /** What a „+” adds; none for a page the shown languages cannot change. */
  readonly adds: readonly AddedBlock[];
  /** What the list says over the blocks. */
  readonly notes: readonly string[];
  readonly absent: readonly AbsentLanguage[];
}

export interface BlockListEvents {
  add(at: number, kind: AddedBlock): void;
  move(at: number, by: -1 | 1): void;
  remove(row: BlockRow): void;
  style(key: string, style: BlockStyle): void;
  align(key: string, align: HypertextAlign | null): void;
  color(key: string, color: HypertextColor | null): void;
  /** Write the text of block `key` in `language`; answers why it was not taken, or null. */
  commit(key: string, language: Language, value: string): string | null;
  typing(key: string, language: Language, value: string): void;
  focused(key: string, language: Language | null): void;
  lines(at: number, lines: number): void;
  /** What a slot of block `key` asks for: its picture's for a null `language`, else its recording's. */
  pick(key: string, language: Language | null, id: AssetId | null): void;
  upload(key: string, language: Language | null, file: File): void;
  dismiss(key: string, language: Language | null): void;
  /** Plays a recording from its start, or holds or resumes the one that plays. */
  toggle(id: AssetId): void;
  openFile(id: AssetId): void;
  /** Give the page `language` with the layout it holds in `from` and no words yet. */
  startTranslation(language: Language, from: Language): void;
  /** Esc in a field that holds nothing typed: the keyboard goes on to another control. */
  leave(): void;
}

/** A control of a block's head. */
export type BlockControl = 'up' | 'down' | 'remove';

export interface BlockList {
  readonly element: HTMLElement;
  show(view: BlockListView): void;
  /** Put the keyboard on the field of block `key` in `language`; false when it shows none. */
  focusText(key: string, language: Language): boolean;
  /** Put the keyboard on the first control of block `key`'s body or on its head; false without it. */
  focusBlock(key: string): boolean;
  /** Put the keyboard on a slot of block `key`, outlining it for a moment from afar; false without one. */
  focusSlot(key: string, language: Language | null, from: 'near' | 'afar'): boolean;
  focusRefusal(key: string, language: Language | null): void;
  /** Put the keyboard on control `control` of the block at `at`. */
  focusControl(at: number, control: BlockControl): void;
  /** Put the keyboard on the „+” before the block at `at`, or the last one for the page's length. */
  focusAdder(at: number): void;
  /** Bring block `key` into view, the keyboard left where it is. */
  reveal(key: string): void;
}

/** The parts of one block's element, kept while it shows. */
interface Parts {
  readonly kind: BlockView['kind'];
  readonly root: HTMLElement;
  readonly caption: HTMLElement;
  readonly controls: Readonly<Record<BlockControl, HTMLButtonElement>>;
  row: BlockRow;
  readonly text?: TextBlock;
  readonly picture?: FileSlot;
  readonly voices?: Map<Language, { readonly row: HTMLElement; readonly slot: FileSlot }>;
  readonly voiceList?: HTMLElement;
  readonly lines?: HTMLInputElement;
  readonly fixed?: { readonly text: HTMLElement; readonly link: HTMLButtonElement };
}

/**
 * The blocks of the open page top down as the book reads them, each with its kind in its head and
 * „↑”, „↓” and „Usuń” there: a heading or a paragraph with its style, alignment and colour over its
 * field and its translation's, a picture's slot, a recording slot per shown language, the count of
 * empty lines, and a converted page's views of the map, view moves and recordings, which it does not
 * change. A quiet „+” stands before each block and after the last. Over them a line says what the
 * book draws, so the author does not look for bold, and a line per shown language the page lacks.
 */
export function createBlockList(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  events: BlockListEvents,
): BlockList {
  const own = words.pages;
  const blocks = own.blocks;
  const root = element('div', 'editor-pages__blocks');
  const can = element('p', 'editor-note editor-pages__can');
  write(can, blocks.can);
  const notes = element('div', 'editor-pages__blocknotes');
  const absent = createAbsentLines(words, names, (language, from) => events.startTranslation(language, from));
  const list = element('div', 'editor-pages__blocklist');
  root.append(can, notes, absent.element, list);

  const parts = new Map<string, Parts>();
  const adders: BlockAdder[] = [];
  let shown: BlockListView | null = null;
  /** The adder before place `at`, made as the page first holds that many places. */
  const adderAt = (at: number): BlockAdder => {
    for (let made = adders.length; made <= at; made++) {
      adders.push(createBlockAdder(blocks, (kind) => events.add(made, kind)));
    }
    const adder = adders[at];
    if (adder === undefined) throw new Error('editor: an adder stands at every place');
    return adder;
  };

  const slotEvents = (parts: () => Parts, language: Language | null) => ({
    pick: (id: AssetId | null) => events.pick(parts().row.key, language, id),
    upload: (file: File) => events.upload(parts().row.key, language, file),
    dismiss: () => events.dismiss(parts().row.key, language),
  });

  function make(row: BlockRow): Parts {
    const block = element('section', 'editor-pages__block');
    block.dataset.kind = row.view.kind;
    const head = element('header', 'editor-pages__blockhead');
    const caption = element('span', 'editor-pages__blockname');
    const controlBox = element('span', 'editor-pages__blockcontrols');
    const control = (name: BlockControl, html: string): HTMLButtonElement => {
      const node = button('on-button editor-pages__control', html);
      node.addEventListener('click', () => {
        const at = made.row.at;
        if (node.getAttribute('aria-disabled') === 'true') return;
        if (name === 'remove') events.remove(made.row);
        else if (at !== null) events.move(at, name === 'up' ? -1 : 1);
      });
      return node;
    };
    const controls = {
      up: control('up', MOVE_ARROWS.up),
      down: control('down', MOVE_ARROWS.down),
      remove: control('remove', GLYPH.bin),
    };
    controlBox.append(controls.up, controls.down, controls.remove);
    head.append(caption);
    block.append(head);
    let made: Parts;
    const view = row.view;
    switch (view.kind) {
      case 'text': {
        const text = createTextBlock(words, names, {
          style: (style) => events.style(made.row.key, style),
          align: (align) => events.align(made.row.key, align),
          color: (color) => events.color(made.row.key, color),
          commit: (language, value) => events.commit(made.row.key, language, value),
          typing: (language, value) => events.typing(made.row.key, language, value),
          focused: (language) => events.focused(made.row.key, language),
          leave: () => events.leave(),
        });
        head.append(text.tools);
        block.append(text.body);
        made = { kind: 'text', root: block, caption, controls, row, text };
        break;
      }
      case 'picture': {
        const picture = createFileSlot(
          files,
          { kind: 'picture' },
          own.picture,
          slotEvents(() => made, null),
        );
        block.append(picture.element);
        made = { kind: 'picture', root: block, caption, controls, row, picture };
        break;
      }
      case 'voice': {
        const voiceList = element('div', 'editor-pages__voices');
        block.append(voiceList);
        made = { kind: 'voice', root: block, caption, controls, row, voices: new Map(), voiceList };
        break;
      }
      case 'blank': {
        const label = element('label', 'editor-pages__lines');
        const said = element('span', '');
        write(said, blocks.lines);
        const lines = element('input', 'editor-textfield editor-pages__linesfield');
        lines.type = 'number';
        lines.min = '1';
        lines.max = String(MAX_BLANK_LINES);
        lines.addEventListener('change', () => {
          const at = made.row.at;
          const count = Number(lines.value);
          if (at !== null && Number.isFinite(count)) events.lines(at, count);
        });
        label.append(said, lines);
        block.append(label);
        made = { kind: 'blank', root: block, caption, controls, row, lines };
        break;
      }
      case 'fixed': {
        const line = element('p', 'editor-pages__fixed');
        const text = element('span', 'editor-maptext');
        const link = button('editor-texts__link');
        write(link, own.marks.inFiles);
        link.addEventListener('click', () => {
          const shownView = made.row.view;
          if (shownView.kind === 'fixed' && shownView.file !== null) events.openFile(shownView.file);
        });
        line.append(text, link);
        block.append(line);
        made = { kind: 'fixed', root: block, caption, controls, row, fixed: { text, link } };
        break;
      }
    }
    head.append(controlBox);
    block.addEventListener('focusin', (event) => {
      if (made.row.view.kind !== 'text' || !(event.target instanceof HTMLTextAreaElement))
        events.focused(made.row.key, null);
    });
    return made;
  }

  function voiceSlot(made: Parts, language: Language) {
    const voices = made.voices;
    if (voices === undefined) throw new Error('editor: a voice block holds its slots');
    const known = voices.get(language);
    if (known !== undefined) return known;
    const row = element('div', 'editor-pages__voice');
    const tag = element('span', 'editor-texts__tag');
    write(tag, names[language]);
    const slot = createFileSlot(
      files,
      { kind: 'recording', toggle: (id) => events.toggle(id) },
      formatMessage(own.voiceIn, { language: names[language] }),
      slotEvents(() => made, language),
    );
    row.append(tag, slot.element);
    const kept = { row, slot };
    voices.set(language, kept);
    return kept;
  }

  function draw(made: Parts, row: BlockRow, length: number): void {
    made.row = row;
    const { view } = row;
    const caption = captionOf(view);
    write(made.caption, caption);
    made.root.dataset.pending = String(row.pending);
    const { up, down, remove } = made.controls;
    const movable = row.at !== null && !row.pending;
    setHidden(up, !movable);
    setHidden(down, !movable);
    setHidden(remove, row.at === null);
    const first = row.at === 0;
    const last = row.at === length - 1;
    setDisabled(up, first);
    setDisabled(down, last);
    const named = (text: string) => formatMessage(text, { block: caption });
    setAttribute(up, 'aria-label', named(blocks.up));
    setTip(up, first ? blocks.first : named(blocks.up));
    setAttribute(down, 'aria-label', named(blocks.down));
    setTip(down, last ? blocks.last : named(blocks.down));
    const removeLabel = row.pending ? blocks.cancel : named(blocks.remove);
    setAttribute(remove, 'aria-label', removeLabel);
    setTip(remove, removeLabel);
    switch (view.kind) {
      case 'text':
        made.text?.show(view);
        break;
      case 'picture':
        made.picture?.show(view.slot);
        break;
      case 'voice': {
        const rows = view.slots.map(({ language, slot }) => {
          const kept = voiceSlot(made, language);
          kept.slot.show(slot);
          return kept.row;
        });
        if (made.voiceList !== undefined) setChildren(made.voiceList, rows);
        break;
      }
      case 'blank':
        if (made.lines !== undefined && document.activeElement !== made.lines)
          made.lines.value = String(view.lines);
        break;
      case 'fixed':
        if (made.fixed !== undefined) {
          write(made.fixed.text, view.text);
          setHidden(made.fixed.link, view.file === null);
        }
        setTip(made.caption, blocks.fixedTip);
        break;
    }
  }

  function captionOf(view: BlockView): string {
    switch (view.kind) {
      case 'text':
        return view.caption;
      case 'fixed':
        return view.caption;
      default:
        return blocks.kinds[view.kind];
    }
  }

  const find = (key: string): Parts | undefined => parts.get(key);
  const byPlace = (at: number): Parts | undefined =>
    [...parts.values()].find((each) => each.row.at === at && !each.row.pending);

  return {
    element: root,
    show(view) {
      shown = view;
      notes.replaceChildren(
        ...view.notes.map((text) => {
          const line = element('p', 'editor-note');
          write(line, text);
          return line;
        }),
      );
      absent.show(view.absent);
      setHidden(can, view.adds.length === 0 && view.rows.length === 0);

      const keys = new Set(view.rows.map((row) => row.key));
      for (const [key, held] of parts) {
        if (keys.has(key)) continue;
        parts.delete(key);
        held.root.remove();
      }
      const nodes: HTMLElement[] = [];
      /** The next place of the page whose „+” stands before its block. */
      let place = 0;
      const offered = view.adds;
      const adderNode = (at: number): HTMLElement => {
        const adder = adderAt(at);
        adder.show(offered, at === view.length);
        return adder.element;
      };
      for (const row of view.rows) {
        // A block waiting for its file stands under the „+” that added it.
        if (row.at !== null) while (place <= row.at) nodes.push(adderNode(place++));
        let made = parts.get(row.key);
        if (made !== undefined && made.kind !== row.view.kind) {
          made.root.remove();
          made = undefined;
        }
        if (made === undefined) {
          made = make(row);
          parts.set(row.key, made);
        }
        draw(made, row, view.length);
        nodes.push(made.root);
      }
      while (place <= view.length) nodes.push(adderNode(place++));
      setChildren(list, nodes);
    },
    focusText(key, language) {
      const made = find(key);
      if (made?.text === undefined) return false;
      made.text.focus(language);
      return true;
    },
    focusBlock(key) {
      const made = find(key);
      if (made === undefined) return false;
      if (made.lines !== undefined) made.lines.focus();
      else if (made.fixed !== undefined && !made.fixed.link.hidden) made.fixed.link.focus();
      else if (made.picture !== undefined) made.picture.focus();
      else {
        const [first] = made.voices?.values() ?? [];
        if (first !== undefined) first.slot.focus();
        else made.controls.remove.focus();
      }
      return true;
    },
    focusSlot(key, language, from) {
      const made = find(key);
      const slot = language === null ? made?.picture : made?.voices?.get(language)?.slot;
      if (slot === undefined) return false;
      if (from === 'afar') slot.land();
      else slot.focus();
      return true;
    },
    focusRefusal(key, language) {
      const made = find(key);
      (language === null ? made?.picture : made?.voices?.get(language)?.slot)?.focusRefusal();
    },
    focusControl(at, control) {
      const made = byPlace(at);
      if (made !== undefined) made.controls[control].focus();
    },
    focusAdder(at) {
      adderAt(Math.min(at, shown?.length ?? 0)).focus();
    },
    reveal(key) {
      find(key)?.root.scrollIntoView({ block: 'center' });
    },
  };
}
