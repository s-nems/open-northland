import type { Language } from '@open-northland/data';
import type { TextWords } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import { element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { showStored, typedOver, writeStored } from '../../controls/stored-text.js';
import type { EditorMessages } from '../../i18n/index.js';

type TextsWords = EditorMessages['texts'];
type Control = HTMLInputElement | HTMLTextAreaElement;

/** A field shows how many characters it holds from this share of its limit on, an editor design value. */
const COUNTER_FROM_SHARE = 0.8;

/**
 * `control` as a field of the stage: with `max` its counter shows near the limit; Esc puts the stored
 * text back; a change commits, and the stored text, trimmed or cut, then stands in place of what was
 * typed; a commit that answers false refused the text, which then stays in the field for the author
 * to mend. With `leave`, Esc in a field that holds nothing typed calls it, to take the keyboard on.
 */
export function textField<Field extends Control>(
  control: Field,
  words: TextsWords,
  max: number | null,
  stored: () => string,
  commit: (value: string) => undefined | false,
  leave?: () => void,
): { readonly control: Field; readonly counter: HTMLElement } {
  const counter = element('span', 'editor-texts__counter');
  const count = (): void => {
    const near = max !== null && control.value.length >= max * COUNTER_FROM_SHARE;
    setHidden(counter, !near);
    if (near) write(counter, formatMessage(words.map.counter, { count: control.value.length, max }));
  };
  if (max !== null) control.maxLength = max;
  control.spellcheck = false;
  control.addEventListener('input', count);
  control.addEventListener('change', () => {
    if (commit(control.value) !== false) writeStored(control, stored());
    count();
  });
  control.addEventListener('keydown', (event) => {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape' || event.isComposing) return;
    // A field holding nothing typed is left: for `leave` where it is given, else by the shell.
    if (!typedOver(control)) {
      if (leave === undefined) return;
      event.preventDefault();
      leave();
      return;
    }
    event.preventDefault();
    writeStored(control, stored());
    count();
    control.select();
  });
  setHidden(counter, true);
  return { control, counter };
}

/** A text of the map in the required language and the second one, as a pair shows it. */
export interface PairView {
  readonly required: Language;
  readonly beside: Language | null;
  readonly words: TextWords;
  /** The tag „do sprawdzenia” of the second language's text, or null. */
  readonly stale: { readonly text: string; readonly tip: string } | null;
  /** A shown language of the text holds characters a field hides. */
  readonly hidden: boolean;
  /** One language holds no such text: its side shows this line in place of its field. */
  readonly gap?: { readonly side: 0 | 1; readonly note: string };
}

export interface FieldPairSpec {
  readonly words: TextsWords;
  readonly names: Readonly<Record<Language, string>>;
  readonly caption: string;
  /** What the text is, which names each field to a screen reader with its language. */
  readonly kind: string;
  /** The lines a multi-line field opens with; null for a one-line field. */
  readonly rows: number | null;
  readonly max: number | null;
  /** Answers false for a text it refused, which the field then keeps. */
  readonly commit: (language: Language, value: string) => undefined | false;
  /** What an empty field says, of either language; absent, the second one says „brak tłumaczenia”. */
  readonly empty?: string;
  /** Esc in a field that holds nothing typed: take the keyboard on to another control. */
  readonly leave?: () => void;
}

/** One text with its translation beside it: the required language's field and the second one's. */
export interface FieldPair {
  readonly root: HTMLElement;
  /** The required language's field and the second language's. */
  readonly fields: readonly [Control, Control];
  show(view: PairView): void;
  /** Put the keyboard on the field of `language`. */
  focus(language: Language): void;
  /** Name the pair anew, as a block that moved on its page reads. */
  relabel(caption: string, kind: string): void;
}

/**
 * A text with its language tag and, while a second language shows, its translation beside it with the
 * placeholder „brak tłumaczenia”. A field that holds the keyboard keeps what the author typed while
 * the rest follows the map.
 */
export function createFieldPair(spec: FieldPairSpec): FieldPair {
  const { words, names } = spec;
  let shown: PairView | null = null;
  const target = (at: 0 | 1): Language | null =>
    at === 0 ? (shown?.required ?? null) : (shown?.beside ?? null);
  const make = (at: 0 | 1) => {
    const control: Control =
      spec.rows === null
        ? quietTextField(element('input', 'editor-textfield editor-texts__field'))
        : Object.assign(element('textarea', 'editor-textfield editor-texts__field'), { rows: spec.rows });
    return textField(
      control,
      words,
      spec.max,
      () => {
        const language = target(at);
        return language === null ? '' : (shown?.words[language] ?? '');
      },
      (value) => {
        const language = target(at);
        if (language !== null) return spec.commit(language, value);
      },
      spec.leave,
    );
  };
  const root = element('div', 'editor-texts__pair');
  const caption = element('span', 'editor-texts__caption');
  write(caption, spec.caption);
  const made = [make(0), make(1)] as const;
  const fields = [made[0].control, made[1].control] as const;
  fields[0].placeholder = spec.empty ?? '';
  fields[1].placeholder = spec.empty ?? words.map.untranslated;
  const tags = [element('span', 'editor-texts__tag'), element('span', 'editor-texts__tag')] as const;
  const first = element('label', 'editor-texts__pairfield');
  first.append(tags[0], fields[0], made[0].counter);
  const second = element('label', 'editor-texts__pairfield');
  const stale = element('span', 'editor-texts__stale');
  second.append(tags[1], fields[1], made[1].counter, stale);
  const gap = element('p', 'editor-note editor-texts__gap');
  setHidden(gap, true);
  const hidden = element('p', 'editor-note editor-texts__hiddennote');
  write(hidden, words.table.hiddenCharactersTip);
  setHidden(hidden, true);
  setHidden(stale, true);
  root.append(caption, first, second, gap, hidden);

  let kind = spec.kind;
  const name = (control: Control, language: Language): void =>
    setAttribute(
      control,
      'aria-label',
      formatMessage(words.map.fieldLabel, { field: kind, language: names[language] }),
    );

  return {
    root,
    fields,
    show(view) {
      shown = view;
      const { required, beside } = view;
      setHidden(hidden, !view.hidden);
      write(tags[0], names[required]);
      showStored(fields[0], view.words[required] ?? '');
      name(fields[0], required);
      // The line of a language that holds no such text stands where its field would.
      const side = view.gap?.side;
      setHidden(gap, side === undefined);
      write(gap, view.gap?.note ?? '');
      if (side === 0) second.before(gap);
      else if (side === 1 && second.nextSibling !== gap) second.after(gap);
      setHidden(first, side === 0);
      setHidden(second, beside === null || side === 1);
      if (beside === null) return;
      write(tags[1], names[beside]);
      showStored(fields[1], view.words[beside] ?? '');
      name(fields[1], beside);
      setHidden(stale, view.stale === null);
      write(stale, view.stale?.text ?? '');
      setTip(stale, view.stale?.tip ?? '');
    },
    focus(language) {
      (language === shown?.beside ? fields[1] : fields[0]).focus();
    },
    relabel(text, named) {
      write(caption, text);
      kind = named;
      if (shown === null) return;
      name(fields[0], shown.required);
      if (shown.beside !== null) name(fields[1], shown.beside);
    },
  };
}
