import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  type LandscapeKind,
  type ObjectSet,
  type OwnedUnit,
  ownable,
  setOwners,
  setSize,
} from '@open-northland/editor/objects';
import { button, element, setChildren, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { type OwnerChoice, paintOwnerChip } from '../options.js';
import type { Person } from '../owned/equipment.js';
import type { RuleLinks } from './rule-links.js';

/** The key of the chips of „Właściciel wszystkich”, which the keyboard finds again once they are drawn
 *  anew. */
const OWNER_KEY = 'objects.owner';

export interface SelectionSummaryDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The name of the kind of a landscape object by its graphic, of an animal species, of a unit. */
  readonly landscapeLabel: (name: string) => string;
  readonly speciesLabel: (species: string) => string;
  readonly unitLabel: (unit: OwnedUnit) => string;
  /** The players a wall, a gate or a unit may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** The fields of the selected people, each edit of which changes all of them at once. */
  readonly people: (people: readonly Person[]) => readonly HTMLElement[];
  readonly links: RuleLinks;
}

/** What several selected objects are. */
export interface SelectionSummary {
  readonly element: HTMLElement;
  /** Sum up `set`; nothing for a set of fewer than two. */
  show(set: ObjectSet): void;
}

/**
 * Several objects: „Zaznaczono 14 obiektów”, the count per kind,
 * „Właściciel wszystkich” when every one of them can have an owner, which gives them all one in one undo
 * step and says before that a crew leaves a vehicle of another owner, the hit points, size, orders and
 * „Wyposażenie” of the people among them, and the groups they are in.
 */
export function createSelectionSummary(deps: SelectionSummaryDeps): SelectionSummary {
  const { model, scope, words } = deps;
  const own = words.objects.select;
  const tag = bcp47Tag();
  const root = element('section', 'editor-objects__properties');
  root.tabIndex = -1;
  const body = element('div', 'editor-objects__props');
  root.append(body);
  const chipsRow = element('div', 'editor-objects__owners');
  chipsRow.setAttribute('role', 'radiogroup');
  chipsRow.setAttribute('aria-label', own.ownerAll);
  let chips: HTMLButtonElement[] = [];
  const roving = rovingGrid(chipsRow, (): GridLines => [chips]);

  const field = (caption: string, ...parts: HTMLElement[]): HTMLElement => {
    const row = element('div', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, caption);
    row.append(label, ...parts);
    return row;
  };
  /** Each kind's name and how many of it the set holds, the most first. */
  const kindCounts = (set: ObjectSet): [string, number][] => {
    const { terrain, script } = scope;
    const counts = new Map<string, number>();
    const count = (name: string): void => {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    };
    for (const node of set.nodes) {
      const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
      if (name !== undefined) count(deps.landscapeLabel(name));
    }
    for (let shoal = 0; shoal < set.shoals.size; shoal++) count(words.objects.shoal);
    for (const unit of script.units) {
      if (!set.units.has(unit.id)) continue;
      count(unit.kind === 'animal' ? deps.speciesLabel(unit.species) : deps.unitLabel(unit));
    }
    return [...counts].sort((a, b) => b[1] - a[1]);
  };
  /** „Właściciel wszystkich”: the players' chips, „niczyje” too while only walls and gates are selected,
   *  the one pressed every one of them has. */
  const ownerRow = (set: ObjectSet): HTMLElement[] => {
    if (!ownable(scope, set, deps.kinds)) return [];
    const { terrain, script } = scope;
    const units = script.units.filter((unit) => set.units.has(unit.id));
    const seats = new Set<number | null>([
      ...[...set.nodes].map((node) => {
        const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
        return owner === NO_OWNER ? null : owner;
      }),
      ...units.map((unit) => (unit.seat === 'wild' ? null : unit.seat)),
    ]);
    const [common] = seats.size === 1 ? seats : [undefined];
    const owners = deps.owners().filter((owner) => units.length === 0 || !owner.closed);
    const choices: readonly (OwnerChoice | null)[] = units.length === 0 ? [null, ...owners] : owners;
    const count = setSize(set);
    chips = choices.map((choice, at) => {
      const chip = button('on-button editor-objects__owner');
      chip.setAttribute('role', 'radio');
      paintOwnerChip(words.objects, chip, choice);
      chip.setAttribute('aria-checked', String((choice?.seat ?? null) === common));
      chip.setAttribute(KEY_ATTRIBUTE, `${OWNER_KEY}.${at}`);
      chip.addEventListener('click', () =>
        setOwners(model, deps.history, scope.subMap, set, choice?.seat ?? null, {
          name: { key: 'objects.steps.owners', params: { count } },
          stage: 'objects',
        }),
      );
      return chip;
    });
    setChildren(chipsRow, chips);
    roving.rest();
    // The game seats in a vehicle only people of its owner, so one owner for the whole selection breaks
    // only a crew tie to a unit outside it.
    const crewed = script.units.some(
      (each) =>
        each.kind === 'person' &&
        each.crews !== undefined &&
        set.units.has(each.id) !== set.units.has(each.crews.vehicle),
    );
    const parts: HTMLElement[] = [chipsRow];
    if (crewed) {
      const note = element('p', 'editor-note editor-objects__crew');
      write(note, own.crewSet);
      parts.push(note);
    }
    return [field(own.ownerAll, ...parts)];
  };

  return {
    element: root,
    show(set) {
      const count = setSize(set);
      setHidden(root, count < 2);
      if (count < 2) return;
      const key = focusedKey(root);
      const title = element('h4', 'editor-objects__title');
      write(title, formatMessage(pluralForm(count, own.count, tag), { count }));
      const list = element('ul', 'editor-objects__kinds');
      for (const [name, held] of kindCounts(set)) {
        const line = element('li', '');
        write(line, formatMessage(own.kindCount, { kind: name, count: held }));
        list.append(line);
      }
      const units = scope.script.units.filter((unit) => set.units.has(unit.id) && unit.kind !== 'signpost');
      const people = units.filter((unit): unit is Person => unit.kind === 'person');
      const groups = deps.links.groupsOf(units);
      setChildren(body, [
        title,
        list,
        ...ownerRow(set),
        ...deps.people(people),
        ...(groups === null ? [] : [groups]),
      ]);
      if (key !== null) focusFirstKey(root, [key], root);
    },
  };
}
