import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  CONDITION_PCT,
  isFigure,
  type LandscapeKind,
  OBJECT_SECTIONS,
  type ObjectSection,
  type ObjectSet,
  type OwnedUnit,
  ownable,
  setConditions,
  setInfinite,
  setOwners,
  setSize,
  sharedCondition,
  sharedInfinite,
} from '@open-northland/editor/objects';
import { bcp47Tag, countText, formatMessage, formatNumber } from '@open-northland/i18n';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { createOptionalNumberField } from '../../../controls/number-field.js';
import { switchRow } from '../../../controls/tool-card/rows.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { HerdEntry } from '../catalogue/entries.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import {
  createInspectorFrame,
  inspectorHeader,
  inspectorRow,
  inspectorSections,
  type SectionFolds,
  type SectionView,
} from '../inspector/parts.js';
import type { OwnerChoice } from '../options/options.js';
import type { Figure } from '../owned/body.js';
import type { Building, BuildingHealthCaptions } from '../owned/condition.js';
import { animalBehaviourSection } from './animal-behaviour.js';
import { animalOwnerSection } from './animal-owner.js';
import { cssColour, SECTION_COLOUR } from './colours.js';
import { sectionCounts } from './hit.js';
import type { RuleLinks } from './rule-links.js';

/** The key of the chips of „Właściciel wszystkich”, which the keyboard finds again once they are drawn
 *  anew. */
const OWNER_KEY = 'objects.owner';
/** The key of the field of the walls' condition. */
const CONDITION_KEY = 'objects.condition';
/** The key of the switch for infinite deposits. */
const INFINITE_KEY = 'objects.infinite';
/** The kinds the summary names, the most numerous first; the rest are counted in one line. An editor
 *  design value: more would push the fields of the selection out of view. */
const MOST_KINDS = 6;

export interface SelectionSummaryDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The kinds whose level is a condition: the walls and the gates. */
  readonly conditions: ReadonlyMap<string, LandscapeKind>;
  /** The deposit kinds (rocks and ore/clay deposits) that can be marked infinite. */
  readonly deposits: ReadonlyMap<string, LandscapeKind>;
  /** The name of the kind of a landscape object by its graphic, of an animal species, of a unit. */
  readonly landscapeLabel: (name: string) => string;
  readonly speciesLabel: (species: string) => string;
  readonly unitLabel: (unit: OwnedUnit) => string;
  /** The players a wall, a gate, a unit or an animal may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** The catalogue's animal species by slug. */
  readonly herds: ReadonlyMap<string, HerdEntry>;
  /** The sections of the selected people, each edit of which changes all of them at once. */
  readonly people: (people: readonly Figure[]) => readonly SectionView[];
  /** The pool, condition and upgrade rows of the selected buildings under `captions`, an edit of which
   *  changes all of them. */
  readonly buildings: (buildings: readonly Building[], captions: BuildingHealthCaptions) => HTMLElement[];
  readonly links: RuleLinks;
  /** Which sections the author folded. */
  readonly folds: SectionFolds;
  /** Keep only the things of `section` selected. */
  readonly narrow: (section: ObjectSection) => void;
}

/** What several selected objects are. */
export interface SelectionSummary {
  readonly element: HTMLElement;
  /** Sum up `set`; nothing for a set of fewer than two. */
  show(set: ObjectSet): void;
}

/**
 * The inspector of several objects: the header with their count and the owner all of them share; „Co
 * zaznaczono”, the count per kind, the most numerous first; „Podstawy” with „Właściciel wszystkich” when
 * every one of them can have an owner, which gives them all one in one undo step and says before that a
 * crew leaves a vehicle of another owner, and the condition of the walls and gates among them, empty
 * where they differ, which one undo step gives them all; „Cechy”, „Zachowanie” and „Wyposażenie” of the people among them, „Zachowanie” of the animals; and the
 * groups they are in under „Skrypty”.
 */
export function createSelectionSummary(deps: SelectionSummaryDeps): SelectionSummary {
  const { model, scope, words } = deps;
  const own = words.objects.select;
  const tag = bcp47Tag();
  const root = element('section', 'editor-objects__properties editor-inspector');
  root.tabIndex = -1;
  const frame = createInspectorFrame();
  root.append(frame.element);
  const ownerChips = createOwnerChips(words.objects, own.ownerAll, OWNER_KEY);
  const animalBehaviour = animalBehaviourSection({ words, model, scope, history: deps.history });
  const animalOwner = animalOwnerSection(deps);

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
  /** A button per catalogue section `set` holds, in the tree's order and the colour its rings take on
   *  the map, with its count; a press keeps only that section selected. None for a set of one section. */
  const sectionRow = (set: ObjectSet): HTMLElement | null => {
    const counts = sectionCounts(scope, deps.kinds, set);
    if (counts.size < 2) return null;
    const row = element('div', 'editor-objects__selected-sections');
    for (const section of OBJECT_SECTIONS) {
      const held = counts.get(section);
      if (held === undefined) continue;
      const label = words.objects.sections[section].label;
      const chip = button('on-button editor-objects__selected-section');
      const swatch = element('span', 'editor-objects__section-swatch');
      swatch.style.background = cssColour(SECTION_COLOUR[section]);
      const name = element('span', '');
      write(name, label);
      const count = element('span', 'editor-objects__kind-count');
      write(count, formatNumber(held));
      chip.append(swatch, name, count);
      setTip(chip, formatMessage(own.onlySection, { section: label }));
      chip.addEventListener('click', () => deps.narrow(section));
      row.append(chip);
    }
    return row;
  };
  /** „Co zaznaczono”: the sections' buttons, a line per kind with its count, and one line for the kinds
   *  past the first few. */
  const kindsSection = (set: ObjectSet, counts: readonly (readonly [string, number])[]): SectionView => {
    const list = element('ul', 'editor-objects__kinds');
    for (const [name, held] of counts.slice(0, MOST_KINDS)) {
      const line = element('li', '');
      const count = element('span', 'editor-objects__kind-count');
      write(count, formatNumber(held));
      const kind = element('span', '');
      write(kind, name);
      line.append(count, kind);
      list.append(line);
    }
    const rest = counts.slice(MOST_KINDS);
    const chips = sectionRow(set);
    const rows: HTMLElement[] = chips === null ? [list] : [chips, list];
    if (rest.length > 0) {
      const more = noteLine(countText(own.kindsMore, rest.length, tag));
      setTip(
        more,
        rest.map(([name, held]) => formatMessage(own.kindCount, { kind: name, count: held })).join('\n'),
      );
      rows.push(more);
    }
    return { id: 'kinds', title: own.selected, rows };
  };
  /** The seat every thing of `set` that can have an owner has, null for „niczyje”; undefined where they
   *  differ. */
  const commonOwner = (set: ObjectSet): number | null | undefined => {
    const { terrain, script } = scope;
    const seats = new Set<number | null>([
      ...[...set.nodes].map((node) => {
        const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
        return owner === NO_OWNER ? null : owner;
      }),
      ...script.units.flatMap((unit) =>
        set.units.has(unit.id) ? [unit.seat === 'wild' ? null : unit.seat] : [],
      ),
    ]);
    const [common] = seats.size === 1 ? seats : [undefined];
    return common;
  };
  /** „Zdrowie (%)” of the walls and gates of `set`, captioned as theirs where other things are
   *  selected too; null where none is. */
  const conditionRow = (set: ObjectSet, count: number): HTMLElement | null => {
    const held = sharedCondition(scope, deps.conditions, set.nodes);
    if (held === null) return null;
    const walls = [...set.nodes].filter((node) => {
      const { lanes, names } = scope.terrain;
      return deps.conditions.has(names.objects[lanes.objectType[node] ?? NO_OBJECT] ?? '');
    });
    const options = words.objects.options;
    const caption = walls.length === count ? options.condition : own.conditionWalls;
    const field = createOptionalNumberField(
      caption,
      options.conditionTip,
      CONDITION_PCT,
      formatMessage(options.conditionRefused, CONDITION_PCT),
      (pct) => {
        // An emptied field of walls that differ asks nothing.
        if (pct !== null)
          setConditions(model, deps.history, scope.subMap, deps.conditions, walls, pct, {
            name: { key: 'objects.steps.condition', params: { count: walls.length } },
            stage: 'objects',
          });
      },
    );
    // The selection's edit waits for the field's commit.
    delete field.input.dataset.toolSetting;
    field.input.setAttribute(KEY_ATTRIBUTE, CONDITION_KEY);
    if (held.kind === 'mixed') field.show(null, words.objects.properties.body.mixed);
    else field.show(held.value, '');
    return inspectorRow(caption, [field.input, field.note]);
  };
  /** „Nieskończone złoże” for the deposits of `set`; null where none is selected. */
  const infiniteRow = (set: ObjectSet): HTMLElement | null => {
    const held = sharedInfinite(scope, deps.deposits, set.nodes);
    if (held === null) return null;
    const depositNodes = [...set.nodes].filter((node) => {
      const { lanes, names } = scope.terrain;
      return deps.deposits.has(names.objects[lanes.objectType[node] ?? NO_OBJECT] ?? '');
    });
    const options = words.objects.options;
    const toggle = switchRow(options.infinite, options.infiniteTip, INFINITE_KEY, (on) =>
      setInfinite(model, deps.history, scope.subMap, deps.deposits, depositNodes, on, {
        name: { key: 'objects.steps.infinite', params: { count: depositNodes.length } },
        stage: 'objects',
      }),
    );
    toggle.control.update(held.kind === 'same' && held.value, true);
    return toggle.row;
  };
  /** „Właściciel wszystkich”: the players' chips, „niczyje” too while only walls and gates are selected,
   *  the one pressed every one of them has. */
  const ownerRow = (set: ObjectSet): HTMLElement | null => {
    if (!ownable(scope, set, deps.kinds)) return null;
    const { script } = scope;
    const units = script.units.some((unit) => set.units.has(unit.id));
    const common = commonOwner(set);
    const owners = deps.owners().filter((owner) => !units || !owner.closed);
    const choices: readonly (OwnerChoice | null)[] = units ? owners : [null, ...owners];
    const count = setSize(set);
    ownerChips.show(
      choices.map((choice) => ({
        choice,
        checked: (choice?.seat ?? null) === common,
        pick: () =>
          setOwners(model, deps.history, scope.subMap, set, choice?.seat ?? null, {
            name: { key: 'objects.steps.owners', params: { count } },
            stage: 'objects',
          }),
      })),
    );
    // The game seats in a vehicle only people of its owner, so one owner for the whole selection breaks
    // only a crew tie to a unit outside it.
    const crewed = script.units.some(
      (each) =>
        each.kind === 'person' &&
        each.crews !== undefined &&
        set.units.has(each.id) !== set.units.has(each.crews.vehicle),
    );
    const parts: HTMLElement[] = [ownerChips.element];
    if (crewed) {
      const note = noteLine(own.crewSet);
      note.classList.add('editor-objects__crew');
      parts.push(note);
    }
    return inspectorRow(own.ownerAll, parts);
  };
  /** „Punkty życia”, „Zdrowie (%)” and „Bez rozbudowy” of the buildings of `set`, the first two captioned
   *  as theirs where other things are selected too. */
  const buildingsRows = (set: ObjectSet, count: number): HTMLElement[] => {
    const buildings = scope.script.units.filter(
      (unit): unit is Building => unit.kind === 'building' && set.units.has(unit.id),
    );
    const { options } = words.objects;
    const alone = buildings.length === count;
    return deps.buildings(buildings, {
      hitpoints: alone ? options.buildingHitpoints : own.hitpointsBuildings,
      condition: alone ? options.condition : own.conditionBuildings,
    });
  };
  /** „Podstawy”: the owner of them all, the condition of the walls, the pool, condition and tier hold of
   *  the buildings, and `animals`, the animals' section's rows; null where none is offered. */
  const basicsSection = (set: ObjectSet, count: number, animals: SectionView | null): SectionView | null => {
    const rows = [
      ownerRow(set),
      infiniteRow(set),
      conditionRow(set, count),
      ...buildingsRows(set, count),
      ...(animals?.rows ?? []),
    ].filter((row): row is HTMLElement => row !== null);
    return rows.length === 0 ? null : { id: 'basics', title: words.objects.properties.basics, rows };
  };

  return {
    element: root,
    show(set) {
      const count = setSize(set);
      setHidden(root, count < 2);
      if (count < 2) return;
      const key = focusedKey(root);
      const units = scope.script.units.filter((unit) => set.units.has(unit.id) && unit.kind !== 'signpost');
      const people = units.filter(isFigure);
      const animals = units.filter((unit) => unit.kind === 'animal');
      const common = ownable(scope, set, deps.kinds) ? commonOwner(set) : undefined;
      const owner =
        common === undefined || common === null
          ? undefined
          : deps.owners().find((choice) => choice.seat === common);
      const kinds = kindCounts(set);
      frame.lay(
        inspectorHeader({
          title: countText(own.count, count, tag),
          kind: countText(own.kindsTotal, kinds.length, tag),
          ...(owner === undefined ? {} : { owner }),
          badge: formatNumber(count),
        }),
        inspectorSections(
          [
            kindsSection(set, kinds),
            basicsSection(
              set,
              count,
              animalOwner(animals, animals.length === count ? own.ownerAll : own.ownerAnimals),
            ),
            ...deps.people(people),
            animalBehaviour(animals),
            deps.links.groupsOf(units),
          ],
          deps.folds,
        ),
      );
      if (key !== null) focusFirstKey(root, [key], root);
    },
  };
}
