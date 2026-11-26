import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  type FindTarget,
  findHits,
  type LandscapeKind,
  type LatticeNode,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  type ObjectCensus,
  objectCensus,
} from '@open-northland/editor/objects';
import { button, element, setDisabled, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownEntry, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, compareLabels, formatMessage, pluralForm } from '../../../../i18n/index.js';
import type { ObjectsMap } from './map.js';

/** The categories the count line names on a map that holds nothing (UI.md "Eraser, find, count line"). */
const EMPTY_MAP_CATEGORIES: readonly ObjectCategory[] = ['trees', 'deposits', 'animals'];
/** The choice of no target. */
const NOTHING = '';

export interface FindDeps {
  readonly words: EditorMessages['objects'];
  readonly scope: () => MapScopeModel;
  /** Every landscape kind of the content by name, which a category reads. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The catalogue's name of a kind the map holds. */
  readonly labelOf: (kind: CensusKind) => string;
  readonly map: Pick<ObjectsMap, 'centreOn' | 'marks'>;
}

/** The panel's foot: „Znajdź na mapie” and the count line. */
export interface FindFoot {
  readonly element: HTMLElement;
  /** The map changed: the list, the hits and the count line read it again after the task. */
  changed(): void;
  /** The stage opened or was left: the ring shows only on the open stage. */
  shown(open: boolean): void;
  dispose(): void;
}

/** A target's choice id: a category, or a kind by what it is. */
function idOf(target: FindTarget): string {
  if (target.by === 'category') return `category:${target.category}`;
  const { kind } = target;
  return kind.thing === 'landscape'
    ? `kind:landscape:${kind.name}`
    : kind.thing === 'herd'
      ? `kind:herd:${kind.species}`
      : 'kind:shoal';
}

/**
 * „Znajdź na mapie” (UI.md "Eraser, find, count line"): a list of the categories the map holds and of the
 * kinds with their counts; choosing one centres the first hit with a white ring and shows „Poprzedni”,
 * „2 z 9” and „Następny”. Finding changes neither the tool nor anything on the map. Under it the count
 * line sums the map by category, animals by head. Both read the map while the stage is open, once a task
 * after it changed.
 */
export function createFindFoot(deps: FindDeps): FindFoot {
  const { words } = deps;
  const find = words.find;
  const tag = bcp47Tag();
  const compare = compareLabels(tag);
  const root = element('div', 'editor-objects__foot');
  let census: ObjectCensus = { categories: new Map(), kinds: [] };
  let targets = new Map<string, FindTarget>();
  let target: FindTarget | null = null;
  let hits: readonly LatticeNode[] = [];
  let at = -1;
  let open = false;
  /** Whether the map changed since it was last read, and the read waiting for the end of the task. */
  let stale = true;
  let pending: number | null = null;

  const picker = dropdownControl<string>({
    label: find.label,
    className: 'on-res-select',
    entries: [],
    active: NOTHING,
    onPick(id) {
      target = targets.get(id) ?? null;
      picker.setActive(target === null ? NOTHING : id);
      hits = target === null ? [] : findHits(deps.scope(), deps.kinds, target);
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
  root.append(picker.root, steps, count);

  /** Show the hit `by` places on from the one shown, round the list, centred and ringed. */
  function step(by: 1 | -1): void {
    if (hits.length > 0) {
      at = (at + by + hits.length) % hits.length;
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
      hits.length === 0 ? find.none : formatMessage(find.at, { at: Math.max(at, 0) + 1, count: hits.length }),
    );
  }
  /** Read the map again: the census, the list of what it holds, the hits of the target, the count line. */
  function read(): void {
    pending = null;
    stale = false;
    const scope = deps.scope();
    census = objectCensus(scope, deps.kinds);
    const categories = OBJECT_CATEGORIES.filter((category) => (census.categories.get(category) ?? 0) > 0);
    const kinds = [...census.kinds]
      .map(({ kind, count }) => ({ kind, count, label: deps.labelOf(kind) }))
      .sort((a, b) => compare(a.label, b.label));
    targets = new Map<string, FindTarget>([
      ...categories.map((category): [string, FindTarget] => {
        const whole: FindTarget = { by: 'category', category };
        return [idOf(whole), whole];
      }),
      ...kinds.map(({ kind }): [string, FindTarget] => {
        const one: FindTarget = { by: 'kind', kind };
        return [idOf(one), one];
      }),
    ]);
    const entries: DropdownEntry<string>[] = [
      { id: NOTHING, label: find.label },
      {
        group: find.whole,
        choices: categories.map((category) => ({
          id: idOf({ by: 'category', category }),
          label: words.categories[category].label,
        })),
      },
      {
        group: find.single,
        choices: kinds.map(({ kind, count, label }) => ({
          id: idOf({ by: 'kind', kind }),
          label: formatMessage(find.kindCount, { kind: label, count }),
        })),
      },
    ];
    picker.setEntries(entries);
    // A target the map no longer holds goes; one it holds keeps its place in the hits.
    if (target !== null && !targets.has(idOf(target))) target = null;
    picker.setActive(target === null ? NOTHING : idOf(target));
    hits = target === null ? [] : findHits(scope, deps.kinds, target);
    at = Math.min(at, hits.length - 1);
    if (target === null || hits.length === 0) deps.map.marks.found(null);
    showSteps();
    showCount(categories);
  }
  function showCount(held: readonly ObjectCategory[]): void {
    const named = held.length === 0 ? EMPTY_MAP_CATEGORIES : held;
    const list = named
      .map((category) => {
        const total = census.categories.get(category) ?? 0;
        return formatMessage(pluralForm(total, words.count[category], tag), { count: total });
      })
      .join(words.count.separator);
    write(count, formatMessage(words.count.line, { list }));
  }

  return {
    element: root,
    changed() {
      stale = true;
      if (open && pending === null) pending = window.setTimeout(read, 0);
    },
    shown(next) {
      open = next;
      if (open && stale) read();
      const hit = hits[at];
      deps.map.marks.found(next && target !== null && hit !== undefined ? hit : null);
    },
    dispose() {
      if (pending !== null) window.clearTimeout(pending);
    },
  };
}
