import type { Language } from '@open-northland/data';
import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import {
  type DropdownChoice,
  type DropdownHandle,
  dropdownControl,
} from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { paintMark } from '../../shell/marks.js';
import { createPopover, type Popover } from '../../shell/popover.js';

/** The select's choice of no second column. */
const ALONE = 'alone';
type BesideChoice = Language | typeof ALONE;

/** An optional language of the map and the texts it misses. */
export interface LanguageChip {
  readonly language: Language;
  readonly missing: number;
}

export interface LanguageBarView {
  readonly required: Language;
  /** In registry order. */
  readonly optional: readonly LanguageChip[];
  /** The language whose missing texts the table lists. */
  readonly pressed: Language | null;
  readonly beside: Language | null;
  /** The game's languages the map does not hold yet. */
  readonly free: readonly Language[];
}

export interface LanguageBarEvents {
  /** A chip pressed: its missing texts, or off again; `byKeyboard` when Enter or Space pressed it. */
  pick(language: Language, byKeyboard: boolean): void;
  remove(language: Language): void;
  add(language: Language): void;
  beside(language: Language | null): void;
}

export interface LanguageBar {
  readonly element: HTMLElement;
  show(view: LanguageBarView): void;
  /** „Dodaj język” while it is open. */
  openPopover(): Popover | undefined;
  dispose(): void;
}

interface ChipParts {
  readonly root: HTMLElement;
  readonly main: HTMLButtonElement;
  readonly mark: HTMLElement;
  readonly word: HTMLElement;
  readonly remove: HTMLButtonElement;
}

/** Keys that walk the chips: the chip that many places on, or the first or the last. */
const CHIP_WALK: Readonly<Record<string, (at: number, count: number) => number>> = {
  ArrowRight: (at, count) => Math.min(count - 1, at + 1),
  ArrowLeft: (at) => Math.max(0, at - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

/**
 * The language bar (UI.md "Language bar"): the required language, one chip per optional language with
 * its missing count and a remove button, „Dodaj język” with the game's languages the map lacks,
 * „Pokaż obok” and the fallback line. Language names are the game's own, each in its own language.
 * The chips are one tab stop: the arrows, Home and End walk them, and Delete removes the one the
 * keyboard is on.
 */
export function createLanguageBar(
  words: EditorMessages['texts'],
  names: Readonly<Record<Language, string>>,
  frame: () => HTMLElement,
  events: LanguageBarEvents,
): LanguageBar {
  const bar = words.languages;
  const root = element('div', 'editor-texts__langbar');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', bar.label);
  const chips = element('div', 'editor-texts__langs');
  const required = element('span', 'editor-texts__lang editor-texts__lang--required');
  const requiredName = element('b', '');
  const requiredWord = element('small', '');
  write(requiredWord, bar.required);
  required.append(requiredName, requiredWord);
  setTip(required, bar.requiredTip);
  const add = button('on-button', GLYPH.plus);
  add.append(bar.add);
  const besideLabel = element('label', 'editor-texts__beside');
  const besideWord = element('span', '');
  write(besideWord, bar.beside);
  let besideSelect: DropdownHandle<BesideChoice> | null = null;
  const fallback = element('p', 'editor-note editor-texts__fallback');
  chips.append(required, add);
  root.append(chips, besideLabel, fallback);

  // Made on its first use: the frame it keeps inside stands once the shell is built.
  let addPopover: Popover | null = null;
  const owned = new Map<Language, ChipParts>();
  let shown: LanguageBarView | null = null;
  /** The chip Tab lands on: the one the keyboard was last on, else the first. */
  let stop: Language | null = null;
  const stopAt = (language: Language | null): void => {
    stop = language;
    for (const [each, parts] of owned) {
      parts.main.tabIndex = each === language ? 0 : -1;
      parts.remove.tabIndex = -1;
    }
  };
  chips.addEventListener('keydown', (event) => {
    const order = (shown?.optional ?? []).map((chip) => chip.language);
    const at = order.findIndex((language) => owned.get(language)?.main === event.target);
    const walk = CHIP_WALK[event.key];
    const here = order[at];
    if (here === undefined) return;
    if (event.key === 'Delete') {
      event.preventDefault();
      events.remove(here);
      return;
    }
    const next = walk === undefined ? undefined : order[walk(at, order.length)];
    if (next === undefined) return;
    event.preventDefault();
    stopAt(next);
    owned.get(next)?.main.focus();
  });

  const chipOf = (language: Language): ChipParts => {
    const known = owned.get(language);
    if (known !== undefined) return known;
    const chip = element('span', 'editor-texts__lang');
    const main = button('editor-texts__lang-main');
    const name = element('b', '');
    write(name, names[language]);
    const mark = element('span', 'editor-mark');
    const word = element('small', '');
    main.append(name, mark, word);
    // A press by the keyboard is a click with no pointer detail.
    main.addEventListener('click', (event) => events.pick(language, event.detail === 0));
    const remove = button('editor-texts__lang-remove', GLYPH.close);
    remove.setAttribute('aria-label', formatMessage(bar.removeLabel, { language: names[language] }));
    setTip(remove, bar.remove);
    remove.addEventListener('click', () => events.remove(language));
    chip.append(main, remove);
    main.setAttribute('aria-keyshortcuts', 'Delete');
    main.addEventListener('focus', () => stopAt(language));
    const parts = { root: chip, main, mark, word, remove };
    owned.set(language, parts);
    return parts;
  };

  const fillAdd = (free: readonly Language[]): HTMLElement[] => {
    const heading = element('h3', 'on-section');
    write(heading, bar.add);
    const list = element('ul', 'editor-texts__addlist');
    for (const language of free) {
      const entry = element('li', '');
      const choice = button('editor-texts__addchoice');
      write(choice, names[language]);
      choice.addEventListener('click', () => {
        addPopover?.close();
        events.add(language);
      });
      entry.append(choice);
      list.append(entry);
    }
    const note = element('p', 'editor-note');
    write(note, bar.addNote);
    return [heading, list, note];
  };
  add.addEventListener('click', () => {
    if (isDisabled(add)) return;
    addPopover ??= createPopover(frame(), add, 'editor-texts__addlang', bar.add);
    if (!addPopover.open) addPopover.body.replaceChildren(...fillAdd(shown?.free ?? []));
    addPopover.toggle();
  });

  const besideEntries = (view: LanguageBarView): DropdownChoice<BesideChoice>[] => [
    { id: ALONE, label: formatMessage(bar.besideNone, { language: names[view.required] }) },
    ...view.optional.map(({ language }) => ({ id: language, label: names[language] })),
  ];

  return {
    element: root,
    openPopover: () => (addPopover?.open === true ? addPopover : undefined),
    show(view) {
      shown = view;
      write(requiredName, names[view.required]);
      for (const [language, parts] of owned) {
        if (view.optional.some((chip) => chip.language === language)) continue;
        parts.root.remove();
        owned.delete(language);
      }
      const nodes = view.optional.map(({ language, missing }) => {
        const parts = chipOf(language);
        const pressed = view.pressed === language;
        setAttribute(parts.main, 'aria-pressed', String(pressed));
        paintMark(parts.mark, missing > 0 ? 'warnings' : 'started', String(missing));
        write(parts.word, missing > 0 ? bar.missing : bar.complete);
        setTip(parts.main, pressed ? bar.hideMissing : bar.showMissing);
        return parts.root;
      });
      const languages = view.optional.map((chip) => chip.language);
      stopAt(stop !== null && languages.includes(stop) ? stop : (languages[0] ?? null));
      // Chips move only among themselves: the popover of „Dodaj język” stands after its button.
      if (nodes.some((node, at) => (at === 0 ? required : nodes[at - 1])?.nextSibling !== node)) {
        add.before(...nodes);
      }
      const full = view.free.length === 0;
      setDisabled(add, full);
      setTip(add, full ? bar.allAdded : '');
      const active = view.beside ?? ALONE;
      if (besideSelect === null) {
        besideSelect = dropdownControl({
          label: bar.beside,
          className: 'on-res-select',
          entries: besideEntries(view),
          active,
          onPick: (id) => events.beside(id === ALONE ? null : id),
        });
        besideSelect.root.classList.add('on-res-field');
        besideLabel.append(besideWord, besideSelect.root);
      } else {
        besideSelect.setEntries(besideEntries(view));
        besideSelect.setActive(active);
      }
      besideSelect.setDisabled(view.optional.length === 0);
      write(fallback, formatMessage(bar.fallback, { inLanguage: words.inLanguage[view.required] }));
    },
    dispose() {
      addPopover?.dispose();
    },
  };
}
