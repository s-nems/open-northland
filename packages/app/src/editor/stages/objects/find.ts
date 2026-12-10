import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  createObjectCounts,
  type FindTarget,
  filterTakes,
  findHits,
  type LandscapeKind,
  OBJECT_SECTIONS,
  type ObjectSection,
  type OwnedKindOf,
} from '@open-northland/editor/objects';
import { button, element, setDisabled, setHidden, write } from '../../../hud/dom/parts/dom.js';
import { type DropdownEntry, dropdownControl } from '../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, compareLabels, countText, formatMessage, formatNumber } from '../../../i18n/index.js';
import type { NodeRange } from '../../layers/range.js';
import type { ObjectsMap } from './map.js';
import { treeGroups } from './picker/tree-nav.js';

/** The sections the count line names on a map that holds nothing. */
const EMPTY_MAP_SECTIONS: readonly ObjectSection[] = ['plants', 'deposits', 'animals'];
/** The sections of units, which a change of the script moves. */
const UNIT_SECTIONS: readonly ObjectSection[] = [
  'animals',
  'buildings',
  'people',
  'monsters',
  'vehicles',
  'signposts',
];
/** The choice of no target. */
const NOTHING = '';

export interface FindDeps {
  readonly words: EditorMessages['objects'];
  readonly scope: () => MapScopeModel;
  /** Every landscape kind of the content by name, which a section reads. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The key the units a seat owns are counted and found under. */
  readonly ownedKind: OwnedKindOf;
  /** The catalogue's name of a kind the map holds. */
  readonly labelOf: (kind: CensusKind) => string;
  readonly map: Pick<ObjectsMap, 'centreOn' | 'marks'>;
}

/** The panel's foot: „Znajdź na mapie” folded to its header, with the count line inside. */
export interface FindFoot {
  readonly element: HTMLElement;
  /** The map's objects changed in `box`, or with null its units or seats somewhere: the count line reads
   *  them again after the task, the list when it next opens, and the hits when a step asks for them or
   *  the change met the hit shown. */
  changed(box: NodeRange | null): void;
  /** The stage opened or was left: the ring shows only on the open stage. */
  shown(open: boolean): void;
  dispose(): void;
}

/** A target's choice id: a department or a section, or a kind by what it is. */
function idOf(target: FindTarget): string {
  if (target.by === 'filter') return target.filter;
  const { kind } = target;
  switch (kind.thing) {
    case 'landscape':
      return `kind:landscape:${kind.name}`;
    case 'herd':
      return `kind:herd:${kind.species}`;
    case 'owned':
      return `kind:owned:${kind.kind}`;
    case 'shoal':
      return 'kind:shoal';
  }
}

/** Whether `target` finds units, which a change of the script without a box may have moved. */
function findsUnits(target: FindTarget): boolean {
  return target.by === 'filter'
    ? UNIT_SECTIONS.some((section) => filterTakes(target.filter, section))
    : target.kind.thing === 'herd' || target.kind.thing === 'owned';
}

/** Where `hit` falls in `hits`, which run in reading order: its index, or the index of the first hit
 *  after it less one half where it is gone. */
function placeOf(hits: readonly MapNode[], hit: MapNode): number {
  const after = hits.findIndex((other) => other.hy > hit.hy || (other.hy === hit.hy && other.hx >= hit.hx));
  if (after === -1) return hits.length - HALF;
  const found = hits[after];
  return found?.hx === hit.hx && found.hy === hit.hy ? after : after - HALF;
}
const HALF = 0.5;

/**
 * „Znajdź na mapie”: a list of the departments and sections of the catalogue's tree the map holds and
 * of the kinds with their counts; choosing one centres the first hit with a white ring and shows
 * „Poprzedni”, „2 z 9” and „Następny”. Finding changes neither the tool nor anything on the map. Under it
 * the count line sums the map by section, animals by head. The count line follows the map while the stage is
 * open, once a task after it changed; the list is listed as it opens, and the hits are found again when a
 * step asks for them or a change meets the hit shown, so an edit costs neither a pass over the map.
 */
export function createFindFoot(deps: FindDeps): FindFoot {
  const { words } = deps;
  const find = words.find;
  const tag = bcp47Tag();
  const compare = compareLabels(tag);
  const root = element('div', 'editor-objects__foot');
  // Folded by default, so the catalogue over it keeps the height; open, it stays open for the session.
  const fold = element('details', 'editor-objects__fold');
  const title = element('summary', '');
  write(title, find.label);
  fold.append(title);
  root.append(fold);
  const counts = createObjectCounts(deps.scope(), deps.kinds, deps.ownedKind);
  let targets = new Map<string, FindTarget>();
  let target: FindTarget | null = null;
  let hits: readonly MapNode[] = [];
  /** The hit shown, an index into the hits; a half lies between two hits, where a shown one went. */
  let at = -1;
  let open = false;
  /** Whether the map changed since the count line, the list and the hits were last read, and the count
   *  line's read waiting for the end of the task. */
  let countStale = true;
  let listStale = true;
  let hitsStale = false;
  /** Whether a change since the count line was last read met the hit shown. */
  let meetsShown = false;
  let pending: number | null = null;

  const picker = dropdownControl<string>({
    label: find.label,
    className: 'on-res-select',
    entries: [{ id: NOTHING, label: find.choose }],
    active: NOTHING,
    beforeOpen: () => {
      if (listStale) list();
    },
    onPick(id) {
      target = targets.get(id) ?? null;
      picker.setActive(target === null ? NOTHING : id);
      hits = target === null ? [] : findHits(deps.scope(), deps.kinds, target, deps.ownedKind);
      hitsStale = false;
      at = -1;
      step(1);
    },
  });
  const previous = button('on-button');
  write(previous, find.previous);
  const position = element('span', 'editor-objects__found');
  position.setAttribute('aria-live', 'polite');
  const next = button('on-button');
  write(next, find.next);
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  const steps = element('div', 'editor-objects__steps');
  steps.append(previous, position, next);
  const count = element('p', 'editor-note editor-objects__count');
  fold.append(picker.root, steps, count);

  /** The hits of the target found again, the one shown kept by its node. */
  function findAgain(): void {
    hitsStale = false;
    const shown = hits[at];
    hits = target === null ? [] : findHits(deps.scope(), deps.kinds, target, deps.ownedKind);
    at = shown === undefined ? -1 : placeOf(hits, shown);
    const kept = hits[at];
    deps.map.marks.found(open && kept !== undefined ? kept : null);
  }
  /** Show the hit `by` places on from the one shown, round the list, centred and ringed. */
  function step(by: 1 | -1): void {
    if (hitsStale) findAgain();
    if (hits.length > 0) {
      // From between two hits, a step goes to the nearer one its way.
      const from = Number.isInteger(at) ? at : at + by * HALF - by;
      at = (from + by + hits.length) % hits.length;
      const hit = hits[at];
      if (hit !== undefined) {
        deps.map.centreOn(hit.hx, hit.hy);
        if (open) deps.map.marks.found(hit);
      }
    } else deps.map.marks.found(null);
    showSteps();
  }
  function showSteps(): void {
    setHidden(steps, target === null);
    setDisabled(previous, hits.length === 0);
    setDisabled(next, hits.length === 0);
    write(
      position,
      hits.length === 0
        ? find.none
        : formatMessage(find.at, {
            at: formatNumber(Math.max(Math.floor(at), 0) + 1),
            count: formatNumber(hits.length),
          }),
    );
  }
  /** The list of what the map holds, the departments and sections first, then the kinds with their
   *  counts. */
  function list(): void {
    listStale = false;
    const census = counts.census();
    const held = new Set(OBJECT_SECTIONS.filter((section) => (census.sections.get(section) ?? 0) > 0));
    const places = treeGroups(words, words.tree.whole, held);
    const kinds = [...census.kinds]
      .map(({ kind, count }) => ({ kind, count, label: deps.labelOf(kind) }))
      .sort((a, b) => compare(a.label, b.label));
    targets = new Map<string, FindTarget>([
      ...places.flatMap(({ choices }) =>
        choices.map(({ id }): [string, FindTarget] => {
          const whole: FindTarget = { by: 'filter', filter: id };
          return [idOf(whole), whole];
        }),
      ),
      ...kinds.map(({ kind }): [string, FindTarget] => {
        const one: FindTarget = { by: 'kind', kind };
        return [idOf(one), one];
      }),
    ]);
    const entries: DropdownEntry<string>[] = [
      { id: NOTHING, label: find.choose },
      ...places,
      {
        group: find.single,
        // The field shows the kind without its count, which the list alone keeps up to date.
        choices: kinds.map(({ kind, count, label }) => ({
          id: idOf({ by: 'kind', kind }),
          label: formatMessage(find.kindCount, { kind: label, count: formatNumber(count) }),
          short: label,
        })),
      },
    ];
    picker.setEntries(entries);
    // A target the map no longer holds goes; one it holds keeps its place in the hits.
    if (target !== null && !targets.has(idOf(target))) {
      target = null;
      hits = [];
      at = -1;
      deps.map.marks.found(null);
      showSteps();
    }
    picker.setActive(target === null ? NOTHING : idOf(target));
  }
  /** The count line, by section as the map stands. */
  function showCount(): void {
    pending = null;
    countStale = false;
    const census = counts.census();
    const held = OBJECT_SECTIONS.filter((section) => (census.sections.get(section) ?? 0) > 0);
    const named = held.length === 0 ? EMPTY_MAP_SECTIONS : held;
    const line = named
      .map((section) => {
        const total = census.sections.get(section) ?? 0;
        return countText(words.count[section], total, tag, { count: formatNumber(total) });
      })
      .join(words.count.separator);
    write(count, formatMessage(words.count.line, { list: line }));
    if (hitsStale && meetsShown) {
      findAgain();
      showSteps();
    }
    meetsShown = false;
  }

  showSteps();
  return {
    element: root,
    changed(box) {
      if (box !== null) counts.changed({ minHx: box.x0, maxHx: box.x1, minHy: box.y0, maxHy: box.y1 });
      countStale = true;
      listStale = true;
      if (target !== null) {
        hitsStale = true;
        const shown = hits[at];
        meetsShown ||=
          box === null
            ? findsUnits(target)
            : shown !== undefined &&
              shown.hx >= box.x0 &&
              shown.hx <= box.x1 &&
              shown.hy >= box.y0 &&
              shown.hy <= box.y1;
      }
      if (open && pending === null) pending = window.setTimeout(showCount, 0);
    },
    shown(next) {
      open = next;
      if (open && countStale) showCount();
      const hit = hits[at];
      deps.map.marks.found(next && target !== null && hit !== undefined ? hit : null);
    },
    dispose() {
      if (pending !== null) window.clearTimeout(pending);
    },
  };
}
