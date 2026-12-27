import type { Language } from '@open-northland/data';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../controls/note.js';
import { createPopover, type Popover } from '../../../controls/popover.js';
import { rowWalk } from '../../../controls/walk.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { paintMark } from '../../../shell/marks.js';

/** An optional language of the map and the texts it misses. */
export interface LanguageChip {
  readonly language: Language;
  readonly missing: number;
}

export interface LanguageBarView {
  readonly required: Language;
  /** In registry order. */
  readonly optional: readonly LanguageChip[];
  /** The one optional language shown beside the required one, which is always on. */
  readonly pressed: Language | null;
  /** The game's languages the map does not hold yet. */
  readonly free: readonly Language[];
}

export interface LanguageBarEvents {
  /** A chip pressed: its language beside the required one in place of any other, or off again. */
  pick(language: Language): void;
  remove(language: Language): void;
  add(language: Language): void;
}

export interface LanguageBar {
  readonly element: HTMLElement;
  show(view: LanguageBarView): void;
  /** „Dodaj język” or the narrow language menu while it is open. */
  openPopover(): Popover | undefined;
  dispose(): void;
}

interface ChipParts {
  readonly root: HTMLElement;
  readonly main: HTMLButtonElement;
  readonly mark: HTMLElement;
  readonly remove: HTMLButtonElement;
}

/** The language bar. At most one optional language is active beside the required one. Wide panels
 *  show compact chips in one row (arrows, Home/End walk them, Delete removes); narrow panels collapse
 *  the optional languages into a single picker button with a vertical menu so the bar stays one row. */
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

  // Pressed for good: a press leaves it on.
  const required = button('editor-texts__lang editor-texts__lang--required');
  setAttribute(required, 'aria-pressed', 'true');
  setDisabled(required, true);
  const requiredName = element('b', '');
  const requiredWord = element('small', '');
  write(requiredWord, bar.required);
  required.append(requiredName, requiredWord);

  const chips = element('div', 'editor-texts__langs');

  // Compact picker for narrow panels: shows the active translation language or the count of translations.
  const pick = button('editor-texts__langpick');
  pick.setAttribute('aria-haspopup', 'dialog');
  const pickLabel = element('b', 'editor-texts__langpick-name');
  const pickMark = element('span', 'editor-mark');
  const pickArrow = element('span', 'editor-texts__langpick-arrow', GLYPH.down);
  pick.append(pickLabel, pickMark, pickArrow);
  setHidden(pick, true);

  const add = button('on-button editor-texts__langadd', GLYPH.plus);
  const addLabel = element('span', 'editor-texts__langadd-label');
  write(addLabel, bar.add);
  add.append(addLabel);
  add.setAttribute('aria-label', bar.add);

  root.append(required, chips, pick, add);

  // Made on their first use: the frame they keep inside stands once the shell is built.
  let addPopover: Popover | null = null;
  let pickPopover: Popover | null = null;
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
    const here = order[at];
    if (here === undefined) return;
    if (event.key === 'Delete') {
      event.preventDefault();
      events.remove(here);
      return;
    }
    const walk = rowWalk(event.key, at, order.length, false);
    const next = walk === null ? undefined : order[walk];
    if (next === undefined) return;
    event.preventDefault();
    stopAt(next);
    owned.get(next)?.main.focus();
  });

  const chipStatus = (missing: number): string => (missing > 0 ? `${missing} ${bar.missing}` : bar.complete);

  const chipOf = (language: Language): ChipParts => {
    const known = owned.get(language);
    if (known !== undefined) return known;
    const chip = element('span', 'editor-texts__lang');
    const main = button('editor-texts__lang-main');
    const name = element('b', '');
    write(name, names[language]);
    const mark = element('span', 'editor-mark');
    main.append(name, mark);
    main.addEventListener('click', () => events.pick(language));
    const remove = button('editor-texts__lang-remove', GLYPH.close);
    remove.setAttribute('aria-label', formatMessage(bar.removeLabel, { language: names[language] }));
    setTip(remove, bar.remove);
    remove.addEventListener('click', () => events.remove(language));
    chip.append(main, remove);
    main.setAttribute('aria-keyshortcuts', 'Delete');
    main.addEventListener('focus', () => stopAt(language));
    const parts = { root: chip, main, mark, remove };
    owned.set(language, parts);
    return parts;
  };

  const fallbackText = (language: Language): string =>
    formatMessage(bar.fallback, { inLanguage: words.inLanguage[language] });

  const fillPick = (view: LanguageBarView): HTMLElement[] => {
    const heading = element('h3', 'on-section');
    write(heading, bar.label);
    const list = element('ul', 'editor-texts__langlist');

    const onlyItem = element('li', 'editor-texts__langitem');
    const onlyButton = button('editor-texts__langchoice');
    setAttribute(onlyButton, 'aria-pressed', String(view.pressed === null));
    const onlyName = element('b', '');
    write(onlyName, formatMessage(bar.onlyRequired, { language: names[view.required] }));
    onlyButton.append(onlyName);
    onlyButton.addEventListener('click', () => {
      pickPopover?.close();
      if (shown?.pressed !== null && shown?.pressed !== undefined) events.pick(shown.pressed);
    });
    onlyItem.append(onlyButton);
    list.append(onlyItem);

    for (const { language, missing } of view.optional) {
      const item = element('li', 'editor-texts__langitem');
      const choice = button('editor-texts__langchoice');
      const pressed = view.pressed === language;
      setAttribute(choice, 'aria-pressed', String(pressed));
      const name = element('b', '');
      write(name, names[language]);
      const status = element('span', 'editor-texts__langstatus');
      const mark = element('span', 'editor-mark');
      paintMark(mark, missing > 0 ? 'warnings' : 'started', String(missing));
      const word = element('small', '');
      write(word, missing > 0 ? bar.missing : bar.complete);
      status.append(mark, word);
      choice.append(name, status);
      choice.addEventListener('click', () => {
        pickPopover?.close();
        events.pick(language);
      });
      const remove = button('editor-texts__lang-remove', GLYPH.close);
      remove.setAttribute('aria-label', formatMessage(bar.removeLabel, { language: names[language] }));
      setTip(remove, bar.remove);
      remove.addEventListener('click', () => {
        pickPopover?.close();
        events.remove(language);
      });
      item.append(choice, remove);
      list.append(item);
    }

    const note = noteLine(fallbackText(view.required));
    return [heading, list, note];
  };

  pick.addEventListener('click', () => {
    if (shown === null || shown.optional.length === 0) return;
    addPopover?.close();
    pickPopover ??= createPopover(frame(), pick, 'editor-texts__langmenu', bar.label);
    if (!pickPopover.open) pickPopover.body.replaceChildren(...fillPick(shown));
    pickPopover.toggle();
  });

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
    const note = noteLine(bar.addNote);
    return [heading, list, note];
  };
  /** Fill open popover `popover` anew, the keyboard back on it where it stood inside. */
  const refill = (popover: Popover, nodes: readonly HTMLElement[]): void => {
    if (popover.body.contains(document.activeElement)) popover.body.focus();
    popover.body.replaceChildren(...nodes);
  };
  add.addEventListener('click', () => {
    if (isDisabled(add)) return;
    pickPopover?.close();
    addPopover ??= createPopover(frame(), add, 'editor-texts__addlang', bar.add);
    if (!addPopover.open) addPopover.body.replaceChildren(...fillAdd(shown?.free ?? []));
    addPopover.toggle();
  });

  return {
    element: root,
    openPopover: () =>
      addPopover?.open === true ? addPopover : pickPopover?.open === true ? pickPopover : undefined,
    show(view) {
      const offered = shown?.free ?? [];
      shown = view;
      write(requiredName, names[view.required]);
      setTip(required, `${bar.requiredTip} ${fallbackText(view.required)}`);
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
        const status = chipStatus(missing);
        setAttribute(parts.main, 'aria-label', `${names[language]}, ${status}`);
        setTip(parts.main, `${status} · ${pressed ? bar.besideOff : bar.besideOn}`);
        return parts.root;
      });
      const languages = view.optional.map((chip) => chip.language);
      stopAt(stop !== null && languages.includes(stop) ? stop : (languages[0] ?? null));
      if (nodes.length !== chips.children.length || nodes.some((node, at) => chips.children[at] !== node)) {
        chips.replaceChildren(...nodes);
      }
      const hasOptional = view.optional.length > 0;
      root.dataset.hasOptional = String(hasOptional);
      const activeInPick =
        document.activeElement === pick || pickPopover?.body.contains(document.activeElement) === true;
      if (!hasOptional && pickPopover?.open === true) pickPopover.close();
      setHidden(pick, !hasOptional);
      if (!hasOptional && activeInPick) add.focus();
      const activeChip =
        view.pressed === null ? undefined : view.optional.find((chip) => chip.language === view.pressed);
      setAttribute(pick, 'aria-pressed', String(activeChip !== undefined));
      if (activeChip !== undefined) {
        write(pickLabel, names[activeChip.language]);
        setHidden(pickMark, false);
        paintMark(pickMark, activeChip.missing > 0 ? 'warnings' : 'started', String(activeChip.missing));
        setTip(pick, `${names[activeChip.language]}: ${chipStatus(activeChip.missing)}`);
      } else if (hasOptional) {
        write(pickLabel, formatMessage(bar.pickNone, { count: view.optional.length }));
        setHidden(pickMark, true);
        setTip(pick, bar.besideOn);
      }
      if (hasOptional && pickPopover?.open === true) refill(pickPopover, fillPick(view));
      const full = view.free.length === 0;
      if (addPopover?.open === true && offered.join() !== view.free.join()) {
        if (full) addPopover.close();
        else refill(addPopover, fillAdd(view.free));
      }
      setDisabled(add, full);
      setTip(add, full ? bar.allAdded : bar.add);
    },
    dispose() {
      addPopover?.dispose();
      pickPopover?.dispose();
    },
  };
}
