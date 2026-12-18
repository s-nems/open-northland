import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { iconButton } from '../../../controls/icon-button.js';
import { seatInk } from '../../../shell/seat-ink.js';
import type { OwnerChoice } from '../options/options.js';

/** A row of the inspector: its caption in the caption column, each control on a line of the control
 *  column. A `wide` row lays its controls under the caption, across both columns. */
export function inspectorRow(caption: string, controls: readonly HTMLElement[], wide = false): HTMLElement {
  const row = element('div', wide ? 'editor-objects__field editor-inspector__wide' : 'editor-objects__field');
  const label = element('span', 'editor-objects__caption');
  write(label, caption);
  row.append(label, ...controls);
  return row;
}

/** Controls of one row that share a line. */
export function inspectorLine(...parts: readonly HTMLElement[]): HTMLElement {
  const line = element('span', 'editor-inspector__line');
  line.append(...parts);
  return line;
}

/** What the inspector's header says is selected. */
export interface HeaderSpec {
  readonly title: string;
  /** What kind of thing it is, in a word. */
  readonly kind: string;
  /** Whose it is: a player, or the words for no player; left out for a thing nobody can own. */
  readonly owner?: OwnerChoice | string;
  /** Paints the thing's picture; false where it has none. */
  readonly paint?: (image: HTMLImageElement) => boolean | Promise<boolean>;
  /** Stands where the picture would: how many things a set holds. */
  readonly badge?: string;
}

/**
 * The inspector's header: the thing's picture or a set's count, its name, and under it its kind and its
 * owner on the owner's colour.
 */
export function inspectorHeader(spec: HeaderSpec): HTMLElement {
  const head = element('header', 'editor-inspector__head');
  const art = element('span', 'editor-inspector__art');
  art.setAttribute('aria-hidden', 'true');
  if (spec.badge !== undefined) {
    write(art, spec.badge);
    art.classList.add('editor-inspector__art--count');
  } else if (spec.paint !== undefined) {
    const image = element('img', '');
    image.alt = '';
    art.append(image);
    // A thing without a picture keeps the slot empty, so every header lines up.
    void Promise.resolve(spec.paint(image)).then((drawn) => {
      if (!drawn) image.remove();
    });
  }
  const text = element('div', 'editor-inspector__names');
  const title = element('h4', 'editor-objects__title');
  write(title, spec.title);
  const what = element('p', 'editor-inspector__what');
  const kind = element('span', 'editor-inspector__kind');
  write(kind, spec.kind);
  what.append(kind);
  if (spec.owner !== undefined) {
    const owner = element('span', 'editor-inspector__owner');
    if (typeof spec.owner === 'string') write(owner, spec.owner);
    else {
      const seat = element('span', 'editor-inspector__seat');
      write(seat, String(spec.owner.seat));
      setColourVar(seat, '--editor-seat', spec.owner.colour);
      setColourVar(seat, '--editor-seat-ink', seatInk(spec.owner.colour));
      const name = element('span', 'editor-inspector__owner-name');
      write(name, spec.owner.name);
      owner.append(seat, name);
    }
    what.append(owner);
  }
  text.append(title, what);
  head.append(art, text);
  return head;
}

/** The × that takes a link or a name off: `label` for a screen reader, `tip` on hover, found again by
 *  `key` once the inspector is drawn anew. */
export function removeButton(label: string, tip: string, key: string, run: () => void): HTMLButtonElement {
  const drop = iconButton(GLYPH.close, label);
  drop.classList.add('editor-objects__link-remove');
  setTip(drop, tip);
  drop.setAttribute(KEY_ATTRIBUTE, key);
  drop.addEventListener('click', run);
  return drop;
}

/** What the controls of an inspector say beside themselves, owned by the inspector that draws them. */
export interface InspectorNotes {
  /** Say `text` beside control `at` and draw the inspector again. */
  tell(at: string, text: string): void;
  /** Hold `text` for control `at` until the inspector is next drawn. */
  keep(at: string, text: string): void;
  /** The words the last edit of control `at` said, as a note, and as text. */
  said(at: string): HTMLElement;
  told(at: string): string;
}

/** One titled part of the inspector. A section without rows is left out. */
export interface SectionView {
  /** Names the section among its inspector's: its fold is remembered and its head found again by it. */
  readonly id: string;
  readonly title: string;
  /** How many things the section lists, beside its title. */
  readonly count?: number;
  readonly rows: readonly HTMLElement[];
  /** Whether the section shows folded until the author opens it: one that holds nothing yet. */
  readonly startsFolded?: boolean;
}

/** A section of the inspector of a `Subject`: its view, or null where the subject has none. An inspector
 *  lists its sections in order, so a new one is a module and a line of that list. */
export type Section<Subject> = (subject: Subject) => SectionView | null;

/** Which sections the author folded or opened, kept while the stage lives so the next selection shows
 *  the same. */
export interface SectionFolds {
  /** Whether section `id` is folded: as the author left it, else as it `starts`. */
  folded(id: string, starts?: boolean): boolean;
  fold(id: string, folded: boolean): void;
}

export function createSectionFolds(): SectionFolds {
  const chosen = new Map<string, boolean>();
  return {
    folded: (id, starts = false) => chosen.get(id) ?? starts,
    fold: (id, on) => {
      chosen.set(id, on);
    },
  };
}

/** The key of a section's head, which the keyboard finds again once the inspector is drawn anew. */
const sectionKey = (id: string): string => `section.${id}`;

/**
 * The sections in order, each under a head that folds it: its title, the count of what it lists, and its
 * rows. Null and empty sections are left out.
 */
export function inspectorSections(
  sections: readonly (SectionView | null)[],
  folds: SectionFolds,
): HTMLElement[] {
  return sections.flatMap((section) => {
    if (section === null || section.rows.length === 0) return [];
    const root = element('section', 'editor-inspector__section');
    root.dataset.section = section.id;
    const head = button('editor-inspector__section-head');
    head.setAttribute(KEY_ATTRIBUTE, sectionKey(section.id));
    const title = element('span', '');
    write(title, section.title);
    head.append(title);
    if (section.count !== undefined) {
      const count = element('span', 'editor-inspector__section-count');
      write(count, String(section.count));
      head.append(count);
    }
    const body = element('div', 'editor-inspector__rows');
    body.append(...section.rows);
    const isFolded = (): boolean => folds.folded(section.id, section.startsFolded);
    const lay = (): void => {
      const folded = isFolded();
      setAttribute(head, 'aria-expanded', String(!folded));
      setHidden(body, folded);
    };
    head.addEventListener('click', () => {
      folds.fold(section.id, !isFolded());
      lay();
    });
    lay();
    root.append(head, body);
    return [root];
  });
}

/** The frame of an inspector: the header on top and, under it, the part that scrolls. */
export interface InspectorFrame {
  readonly element: HTMLElement;
  /** Lay `header` and under it `parts`; what was scrolled stays where it was. */
  lay(header: HTMLElement, parts: readonly HTMLElement[]): void;
}

/** A frame whose header never scrolls away, so the author always sees what the fields under it are of. */
export function createInspectorFrame(): InspectorFrame {
  const root = element('div', 'editor-objects__props');
  const head = element('div', '');
  const scroll = element('div', 'editor-inspector__scroll');
  root.append(head, scroll);
  return {
    element: root,
    lay(header, parts) {
      setChildren(head, [header]);
      setChildren(scroll, parts);
    },
  };
}

/** A group of a section's switches under a short heading of its own. */
export interface SwitchGroup {
  readonly title: string;
  readonly switches: readonly HTMLElement[];
}

/** The rows of `groups`, each under its heading; a lone switch stands without one. Empty groups are left
 *  out. */
export function switchGroups(groups: readonly SwitchGroup[]): HTMLElement[] {
  const filled = groups.filter((group) => group.switches.length > 0);
  const total = filled.reduce((sum, group) => sum + group.switches.length, 0);
  return filled.flatMap((group) => {
    if (total === 1) return [...group.switches];
    const box = element('div', 'editor-inspector__group');
    box.setAttribute('role', 'group');
    const title = element('h5', 'editor-inspector__group-title');
    write(title, group.title);
    box.setAttribute('aria-label', group.title);
    box.append(title, ...group.switches);
    return [box];
  });
}

/** A section of behaviour switches: its head counts those on, and it starts folded with none on, as most
 *  things of a map have none. */
export function behaviourView(
  title: string,
  on: number,
  rows: readonly HTMLElement[],
  id = 'behaviour',
): SectionView {
  return { id, title, ...(on > 0 ? { count: on } : {}), rows, startsFolded: on === 0 };
}
