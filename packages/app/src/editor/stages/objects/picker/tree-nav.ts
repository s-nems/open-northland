import {
  OBJECT_TREE,
  type ObjectBranch,
  type ObjectDepartment,
  type ObjectFilter,
  type ObjectSection,
} from '@open-northland/editor/objects';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { DropdownEntry, DropdownGroup } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import { layChipRows } from './chip-rows.js';

/** The words of one navigation: its caption, if it shows one, its accessible name, and the chip for
 *  everything with its tooltip. */
export interface TreeNavWords {
  readonly caption: string | null;
  readonly label: string;
  readonly all: string;
  readonly allTip: string;
}

/** The departments that hold a section of `present`, each with the sections of it `present` holds. */
export function presentTree(present: ReadonlySet<ObjectSection>): readonly ObjectBranch[] {
  return OBJECT_TREE.flatMap(({ department, sections }) => {
    const held = sections.filter((section) => present.has(section));
    return held.length === 0 ? [] : [{ department, sections: held }];
  });
}

/** The department `filter` names or holds a section of; null for everything. */
const departmentOfFilter = (filter: ObjectFilter, tree: readonly ObjectBranch[]): ObjectDepartment | null =>
  filter === 'all'
    ? null
    : (tree.find(
        ({ department, sections }) => department === filter || sections.some((one) => one === filter),
      )?.department ?? null);

export interface TreeNav {
  readonly element: HTMLElement;
  /** Press the chips of `filter`, with the sections of its department under the departments; under a
   *  search, fade the chips of the departments and sections `held` holds no hit of. */
  show(filter: ObjectFilter, held?: ReadonlySet<ObjectSection> | null): void;
}

/**
 * The catalogue's tree as two rows of chips: everything and the departments `present` holds a section of,
 * and under them, smaller, the sections of the department chosen, where it has more than one. One tab
 * stop the arrows walk, Up and Down between the rows. A click chooses its filter: a department its whole,
 * a section its own.
 */
export function createTreeNav(
  words: Pick<EditorMessages['objects'], 'departments' | 'sections'>,
  own: TreeNavWords,
  present: ReadonlySet<ObjectSection>,
  choose: (filter: ObjectFilter) => void,
  signal: AbortSignal,
): TreeNav {
  const tree = presentTree(present);
  const root = element('div', 'editor-objects__tree');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', own.label);
  const departmentRow = element('div', 'editor-objects__chips editor-objects__departments');
  const sectionRow = element('div', 'editor-objects__chips editor-objects__sections');
  const allChip = button('on-button editor-objects__chip');
  write(allChip, own.all);
  setTip(allChip, own.allTip);
  allChip.addEventListener('click', () => choose('all'));
  const departmentChips = tree.map(({ department }) => {
    const chip = button('on-button editor-objects__chip');
    chip.dataset.department = department;
    write(chip, words.departments[department].label);
    setTip(chip, words.departments[department].tip);
    chip.addEventListener('click', () => choose(department));
    return { department, chip };
  });
  const sectionChips = new Map(
    tree.flatMap(({ sections }) =>
      sections.map((section) => {
        const chip = button('on-button editor-objects__chip editor-objects__section');
        chip.dataset.section = section;
        write(chip, words.sections[section].label);
        setTip(chip, words.sections[section].tip);
        chip.addEventListener('click', () => choose(section));
        return [section, chip] as const;
      }),
    ),
  );
  departmentRow.append(allChip, ...departmentChips.map(({ chip }) => chip));
  if (own.caption !== null) {
    const caption = element('span', 'editor-objects__caption');
    write(caption, own.caption);
    root.append(caption);
  }
  root.append(departmentRow, sectionRow);
  sectionRow.hidden = true;
  const departmentLayout = layChipRows(departmentRow, signal);
  const sectionLayout = layChipRows(sectionRow, signal);
  /** The section chips shown: those of the open department, where it has more than one. */
  let open: readonly HTMLButtonElement[] = [];
  /** The department row's chip pressed when it was last laid out, null before it first shows. */
  let pressedChip: HTMLButtonElement | null = null;
  const roving = rovingGrid(
    root,
    (): GridLines => [
      [allChip, ...departmentChips.map(({ chip }) => chip)],
      ...(open.length > 0 ? [open] : []),
    ],
  );
  return {
    element: root,
    show(filter, held = null) {
      const department = departmentOfFilter(filter, tree);
      setAttribute(allChip, 'aria-pressed', String(filter === 'all'));
      for (const { department: id, chip } of departmentChips) {
        setAttribute(chip, 'aria-pressed', String(id === department));
        const sections = tree.find((branch) => branch.department === id)?.sections ?? [];
        chip.toggleAttribute('data-empty', held !== null && !sections.some((section) => held.has(section)));
      }
      // A pressed chip's word is bolder: the row is measured again once another is pressed.
      const pressed = departmentChips.find((one) => one.department === department)?.chip ?? allChip;
      if (pressed !== pressedChip) departmentLayout.lay();
      pressedChip = pressed;
      const sections = tree.find((branch) => branch.department === department)?.sections ?? [];
      const next = sections.length > 1 ? sections.flatMap((section) => sectionChips.get(section) ?? []) : [];
      for (const [section, chip] of sectionChips) {
        setAttribute(chip, 'aria-pressed', String(section === filter));
        chip.toggleAttribute('data-empty', held !== null && !held.has(section));
      }
      if (next.length !== open.length || next.some((chip, at) => chip !== open[at])) {
        open = next;
        setChildren(sectionRow, open);
        sectionRow.hidden = open.length === 0;
        sectionLayout.lay();
      }
      roving.rest();
    },
  };
}

/** The catalogue's tree as groups of a dropdown, with the same words: under each department `present`
 *  holds a section of, its whole as `whole` names it and its sections. */
export function treeGroups(
  words: Pick<EditorMessages['objects'], 'departments' | 'sections'>,
  whole: string,
  present: ReadonlySet<ObjectSection>,
): DropdownGroup<Exclude<ObjectFilter, 'all'>>[] {
  return presentTree(present).map(({ department, sections }) => {
    const label = words.departments[department].label;
    return {
      group: label,
      choices: [
        { id: department, label: whole, short: label },
        ...sections.map((section) => ({ id: section, label: words.sections[section].label })),
      ],
    };
  });
}

/** The catalogue's tree as the entries of a dropdown: everything as `all` names it, then
 *  {@link treeGroups}. */
export function treeEntries(
  words: Pick<EditorMessages['objects'], 'departments' | 'sections'>,
  own: { readonly all: string; readonly whole: string },
  present: ReadonlySet<ObjectSection>,
): DropdownEntry<ObjectFilter>[] {
  return [{ id: 'all', label: own.all }, ...treeGroups(words, own.whole, present)];
}
