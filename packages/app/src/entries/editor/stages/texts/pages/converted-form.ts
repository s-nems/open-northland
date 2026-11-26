import type { Language } from '@open-northland/data';
import type { AssetId } from '@open-northland/data/map-format';
import type { ParagraphRefusal } from '@open-northland/editor/texts';
import { button, element, setChildren, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { hasWords, searchWords } from '../../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import { hasHiddenCharacters } from '../../../shell/map-text.js';
import { createSearchField } from '../../../shell/search-field.js';
import { createFieldPair, type FieldPair } from '../field-pair.js';
import type { ParagraphCell } from './converted.js';

type TextsWords = EditorMessages['texts'];

/** Lines a paragraph of a converted page opens with before it grows with its text, an editor design
 *  value. */
const PARAGRAPH_ROWS = 2;
/** From this many paragraphs a page offers the search over them, an editor design value. */
const SEARCH_FROM_PARAGRAPHS = 8;

/** What stands between two paragraphs, as its line reads. */
export interface MarkLine {
  readonly text: string;
  /** The picture's URL, or null for a mark without one or a picture the session holds no bytes of. */
  readonly thumb: string | null;
  /** The map's file the mark shows or plays, which its link opens in „Pliki”. */
  readonly file: AssetId | null;
}

export type ConvertedFormRow =
  | {
      readonly kind: 'paragraph';
      readonly cells: readonly [ParagraphCell] | readonly [ParagraphCell, ParagraphCell];
    }
  | { readonly kind: 'mark'; readonly line: MarkLine };

/** A shown language the page holds no blocks in. */
export interface AbsentLanguage {
  readonly language: Language;
  /** The language the player reads the page in instead, whose layout a translation starts from; null
   *  for a page no language holds. */
  readonly from: Language | null;
}

export interface ConvertedFormView {
  /** The page, which a search and a refusal belong to. */
  readonly key: string;
  readonly rows: readonly ConvertedFormRow[];
  /** The shown languages the page holds blocks in: the first column's, then the second's. */
  readonly languages: readonly Language[];
  readonly absent: readonly AbsentLanguage[];
}

export interface ConvertedFormEvents {
  /** Write the paragraph block `block` holds in `language`; answers why it was not written, or null. */
  paragraph(language: Language, block: number, value: string): ParagraphRefusal | null;
  /** The keyboard came to that paragraph. */
  focused(language: Language, block: number): void;
  /** The field of that paragraph reads `value` now, not written yet. */
  typing(language: Language, block: number, value: string): void;
  /** Give the page `language` with the layout it holds in `from` and no words yet. */
  startTranslation(language: Language, from: Language): void;
  /** Show the map's file `id` in „Pliki”. */
  openFile(id: AssetId): void;
  replace(): void;
  /** Esc in a paragraph that holds nothing typed: the keyboard goes on to another control. */
  leave(): void;
}

export interface ConvertedForm {
  readonly element: HTMLElement;
  show(view: ConvertedFormView): void;
  /** Put the keyboard on the paragraph block `block` holds in `language`; false when the form shows
   *  no such paragraph. */
  focusParagraph(language: Language, block: number): boolean;
  /** Bring that paragraph into view where the form shows it, the keyboard left where it is. */
  revealParagraph(language: Language, block: number): void;
  /** Put the keyboard on „Zastąp stroną edytora”. */
  focusReplace(): void;
}

/** A paragraph's fields with the cells they show now, none while the page shows no such paragraph. */
interface ParagraphFields {
  readonly pair: FieldPair;
  readonly refusal: HTMLElement;
  cells: readonly ParagraphCell[];
  /** The text a field was refused, which it keeps for the author to mend. */
  typed: { readonly language: Language; readonly value: string } | null;
}

/**
 * The form of a converted page (UI.md "Tab „Odprawy”"): the note that the page keeps its own layout, a
 * line for each shown language the page lacks with the way to start its translation, a search over the
 * paragraphs of a long page, then a field per paragraph beside the same paragraph of the second
 * language, with a line where the page shows a picture or views of the map, starts a recording or
 * moves the main view, and „Zastąp stroną edytora”. A paragraph one language holds alone stands in
 * that language's column, the other side saying so. A field writes its paragraph when it is left; a
 * text it does not take stays in it, with the reason beside it, until it takes one or Esc.
 */
export function createConvertedForm(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  localeTag: string,
  events: ConvertedFormEvents,
): ConvertedForm {
  const own = words.pages;
  const note = (text: string, className = ''): HTMLElement => {
    const node = element('p', `editor-note ${className}`);
    write(node, text);
    return node;
  };
  const counted = (forms: PluralForms, count: number, params: Record<string, number> = {}): string =>
    formatMessage(pluralForm(count, forms, localeTag), { ...params, count });

  const root = element('div', 'editor-pages__converted');
  const absent = element('div', 'editor-pages__absent');
  const tools = element('div', 'editor-pages__find');
  const found = note('', 'editor-pages__found');
  found.setAttribute('aria-live', 'polite');
  let query = '';
  let shown: ConvertedFormView | null = null;
  const search = createSearchField(
    { placeholder: own.find, label: own.find, tip: own.findTip },
    'editor-pages__findfield',
    () => {
      query = search.input.value;
      searched();
      draw();
    },
  );
  /** The paragraphs the search found when its words last changed, by their first cell; null while it
   *  reads nothing. A paragraph edited since stays listed, so the keyboard keeps its place. */
  let kept: ReadonlySet<string> | null = null;
  const rowKey = ([first]: readonly ParagraphCell[]): string => `${first?.language}/${first?.block}`;
  function searched(): void {
    const wanted = searchWords(query);
    kept =
      wanted.length === 0 || shown === null
        ? null
        : new Set(
            shown.rows.flatMap((row) =>
              row.kind === 'paragraph' && hasWords(row.cells.map((cell) => cell.text).join('\n'), wanted)
                ? [rowKey(row.cells)]
                : [],
            ),
          );
  }
  tools.append(search.element, found);
  const paragraphs = element('div', 'editor-pages__paragraphs');
  const replace = button('on-button');
  write(replace, own.replace);
  replace.addEventListener('click', () => events.replace());
  root.append(
    note(own.convertedNote, 'editor-pages__callout'),
    absent,
    tools,
    paragraphs,
    replace,
    note(own.replaceNote),
  );

  /** A paragraph's caption; one a single language holds names the language, so two languages' paragraphs
   *  of one number read apart. */
  const caption = ({ style, number, language }: ParagraphCell, alone: boolean): string => {
    const plain =
      style === 'body'
        ? formatMessage(own.paragraph, { number })
        : number === 1
          ? own.paragraphTitle
          : formatMessage(own.paragraphTitleNumbered, { number });
    return alone
      ? formatMessage(own.paragraphAlone, { caption: plain, inLanguage: words.inLanguage[language] })
      : plain;
  };
  /** Each paragraph's fields by the language, style and number of its first cell and whether it stands
   *  alone, kept while the form lives so a redraw keeps the keyboard and what was typed. */
  const fields = new Map<string, ParagraphFields>();
  const fieldsOf = (first: ParagraphCell, alone: boolean): ParagraphFields => {
    const key = `${first.language}/${first.style}/${first.number}/${alone}`;
    const known = fields.get(key);
    if (known !== undefined) return known;
    const refusal = note('', 'editor-pages__refusal');
    refusal.setAttribute('role', 'alert');
    setHidden(refusal, true);
    const made: ParagraphFields = {
      cells: [],
      typed: null,
      refusal,
      pair: createFieldPair({
        words,
        names,
        caption: caption(first, alone),
        kind: caption(first, alone),
        rows: PARAGRAPH_ROWS,
        max: null,
        empty: own.paragraphEmpty,
        leave: () => events.leave(),
        commit(language, value) {
          const cell = made.cells.find((each) => each.language === language);
          if (cell === undefined) return undefined;
          const refused = events.paragraph(language, cell.block, value);
          setHidden(refusal, refused === null);
          made.typed = refused === null ? null : { language, value };
          if (refused === null) return undefined;
          write(refusal, own.paragraphRefusals[refused]);
          return false;
        },
      }),
    };
    made.pair.root.classList.add('editor-pages__paragraph');
    made.pair.root.append(refusal);
    /** The cell the field an event came from shows. */
    const cellOf = (target: EventTarget | null): ParagraphCell | undefined => {
      const language = shown?.languages[made.pair.fields.findIndex((field) => field === target)];
      return made.cells.find((cell) => cell.language === language);
    };
    made.pair.root.addEventListener('focusin', (event) => {
      const cell = cellOf(event.target);
      if (cell !== undefined) events.focused(cell.language, cell.block);
    });
    made.pair.root.addEventListener('input', (event) => {
      const cell = cellOf(event.target);
      if (cell !== undefined && event.target instanceof HTMLTextAreaElement)
        events.typing(cell.language, cell.block, event.target.value);
    });
    // Esc puts the stored text back, so the text the field was refused and its reason go.
    made.pair.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || made.typed === null) return;
      made.typed = null;
      setHidden(refusal, true);
    });
    fields.set(key, made);
    return made;
  };

  const markLine = (line: MarkLine): HTMLElement => {
    const node = element('p', 'editor-pages__between');
    if (line.thumb !== null) {
      const thumb = element('img', 'editor-pages__thumb');
      thumb.loading = 'lazy';
      thumb.alt = '';
      thumb.src = line.thumb;
      node.append(thumb);
    }
    const text = element('span', 'editor-maptext');
    write(text, line.text);
    node.append(text);
    const { file } = line;
    if (file !== null) {
      const link = button('editor-texts__link');
      write(link, own.marks.inFiles);
      link.addEventListener('click', () => events.openFile(file));
      node.append(link);
    }
    return node;
  };
  /** The mark lines by what they read, so a redraw keeps a link the keyboard is on. */
  let marks = new Map<string, HTMLElement>();

  /** Each absent language's line, kept while it stays, so a redraw keeps its button under the keyboard. */
  let absentLines = new Map<string, HTMLElement>();
  function absentLine({ language, from }: AbsentLanguage): HTMLElement {
    const line = element('p', 'editor-pages__absentline');
    const said = element('span', '');
    write(
      said,
      from === null
        ? formatMessage(own.convertedAbsentAll, { language: names[language] })
        : formatMessage(own.convertedAbsent, {
            language: names[language],
            inShown: words.inLanguage[from],
          }),
    );
    line.append(said);
    if (from !== null) {
      const start = button('on-button');
      write(start, formatMessage(own.startTranslation, { language: names[from] }));
      start.addEventListener('click', () => events.startTranslation(language, from));
      const after = element('small', 'editor-pages__absentafter');
      write(after, formatMessage(own.startTranslationNote, { inShown: words.inLanguage[from] }));
      line.append(start, after);
    }
    return line;
  }
  function drawAbsent(view: ConvertedFormView): void {
    const next = new Map<string, HTMLElement>();
    for (const each of view.absent) {
      const key = `${each.language}/${each.from ?? ''}`;
      next.set(key, absentLines.get(key) ?? absentLine(each));
    }
    absentLines = next;
    setChildren(absent, [...next.values()]);
  }

  function draw(): void {
    if (shown === null) return;
    const all = shown.rows.filter((row) => row.kind === 'paragraph');
    const [left, right] = shown.languages;
    for (const held of fields.values()) held.cells = [];
    const next = new Map<string, HTMLElement>();
    const nodes = shown.rows.flatMap((row, at): HTMLElement[] => {
      if (row.kind === 'mark') {
        // A search shows the paragraphs it found and nothing between them.
        if (kept !== null) return [];
        const key = `${at}/${row.line.text}/${row.line.thumb ?? ''}`;
        const node = marks.get(key) ?? markLine(row.line);
        next.set(key, node);
        return [node];
      }
      if (kept !== null && !kept.has(rowKey(row.cells))) return [];
      const [first, second] = row.cells;
      // One of two shown languages holds the paragraph: the other's side says it holds none.
      const other = second === undefined ? (first.language === left ? right : left) : undefined;
      const held = fieldsOf(first, other !== undefined);
      held.cells = row.cells;
      held.pair.show({
        required: left ?? first.language,
        beside: right ?? null,
        words: Object.fromEntries(row.cells.map((cell) => [cell.language, cell.text])),
        stale: null,
        hidden: row.cells.some((cell) => hasHiddenCharacters(cell.text, { lineBreaks: true })),
        ...(other === undefined
          ? {}
          : {
              gap: {
                side: first.language === left ? 1 : 0,
                note: formatMessage(own.paragraphOnly, {
                  inLanguage: words.inLanguage[first.language],
                  inOther: words.inLanguage[other],
                }),
              },
            }),
      });
      // A field showStored wrote over keeps the text it was refused.
      const { typed } = held;
      const field =
        typed === null ? undefined : held.pair.fields[shown?.languages.indexOf(typed.language) ?? -1];
      if (typed !== null && field !== undefined && field.value !== typed.value) field.value = typed.value;
      return [held.pair.root];
    });
    marks = next;
    setChildren(paragraphs, nodes);
    setHidden(tools, all.length < SEARCH_FROM_PARAGRAPHS);
    write(found, kept === null ? '' : counted(own.found, all.length, { matched: kept.size }));
  }

  return {
    element: root,
    show(view) {
      if (shown?.key !== view.key) {
        query = '';
        search.input.value = '';
        kept = null;
        for (const held of fields.values()) {
          setHidden(held.refusal, true);
          held.typed = null;
        }
      }
      shown = view;
      drawAbsent(view);
      draw();
    },
    focusParagraph(language, block) {
      const holds = (cells: readonly ParagraphCell[]): boolean =>
        cells.some((cell) => cell.language === language && cell.block === block);
      // A search that hides the paragraph gives way to it.
      if (query !== '' && ![...fields.values()].some((held) => holds(held.cells))) {
        query = '';
        search.input.value = '';
        kept = null;
        draw();
      }
      for (const { pair, cells } of fields.values()) {
        if (!holds(cells)) continue;
        pair.focus(language);
        return true;
      }
      return false;
    },
    revealParagraph(language, block) {
      for (const { pair, cells } of fields.values()) {
        if (cells.some((cell) => cell.language === language && cell.block === block))
          pair.root.scrollIntoView({ block: 'center' });
      }
    },
    focusReplace: () => replace.focus(),
  };
}
