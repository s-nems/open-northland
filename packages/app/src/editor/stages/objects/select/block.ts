import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  copiedCount,
  isOwnedUnit,
  type LandscapeKind,
  nodeIndex,
  type ObjectFilter,
  type ObjectSet,
  type SetChecks,
  setSize,
} from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import type { GroupId, RuleId } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { focusFirstKey } from '../../../controls/control-key.js';
import {
  type CatalogueEntry,
  entrySection,
  type HerdEntry,
  type LandscapeEntry,
  pictureOf,
  type ShoalEntry,
} from '../catalogue/entries.js';
import type { SectionFolds, SectionView } from '../inspector/parts.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options/options.js';
import type { OwnedUnits } from '../owned/units.js';
import { createObjectThumbs, paintShoal, THUMB_PX } from '../picker/thumbs.js';
import type { ObjectsContent } from '../stage.js';
import type { ObjectClipboard } from './clipboard.js';
import { ofCategory, onlyThing, type Thing, thingSet } from './hit.js';
import { createObjectProperties } from './object-properties.js';
import { createSelectPanel } from './panel.js';
import { setRefusalText } from './refusals.js';
import { createRuleLinks } from './rule-links.js';
import { createSelectTool, type SelectTool } from './select-tool.js';
import { createSelectionSummary } from './summary.js';

export interface SelectBlockDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly content: Pick<
    ObjectsContent,
    'grounds' | 'speciesLabel' | 'chestReward' | 'sprite' | 'animalPicture' | 'fishPicture'
  >;
  readonly map: ObjectsMap;
  readonly clipboard: ObjectClipboard;
  /** Every kind of the catalogue, and every landscape kind by name. */
  readonly catalogue: readonly CatalogueEntry[];
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The stage's buildings, people, vehicles and signposts: their names, trials and properties. */
  readonly owned: Pick<
    OwnedUnits,
    'names' | 'placing' | 'properties' | 'peopleLinks' | 'peopleSections' | 'buildingsCondition'
  >;
  /** Which sections of the inspector the author folded. */
  readonly folds: SectionFolds;
  /** The players a wall, a gate or a unit may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** Open group `id` or rule `id` in Reguły, leaving the way back here. */
  readonly openGroup: (id: GroupId) => void;
  readonly openRule: (id: RuleId) => void;
  readonly toast: (text: string) => void;
  /** Whether a building of `house` is a headquarters, which a removal asks about. */
  readonly isHeadquarters: HeadquartersTest;
  /** Whether the stage is open with „Zaznacz” chosen and nothing else holds the keys. */
  readonly selects: () => boolean;
  /** Whether the stage is open, whose panel then takes the keyboard a change of the selection took. */
  readonly open: () => boolean;
  /** The stage's panel, which takes the keyboard back. */
  readonly panel: HTMLElement;
  /** The selection changed to `count` things, before the keyboard finds what holds it. */
  readonly changed: (count: number) => void;
}

/** „Zaznacz” of the Obiekty stage with its block. */
export interface SelectBlock {
  /** The block of the tool: the filter, what is selected and its actions. */
  readonly element: HTMLElement;
  readonly tool: SelectTool;
  /** The section „Skrypty” of `unit`, which the properties of a building, person, vehicle or signpost
   *  show too. */
  links(unit: MapModel['main']['script']['units'][number]): SectionView;
  /** What `thing` is, as its properties name it. */
  nameOf(thing: Thing): string;
  /** Open group `id` in Reguły, the way back giving the keyboard to the control of key `at`. */
  openGroup(id: GroupId, at: string): void;
  /** Select `thing` and bring it into view. */
  showThing(thing: Thing): void;
  /** Back from Reguły: the keyboard returns to the link the author left by, else to the panel. */
  returned(): void;
  /** The stage opened or left, or „Zaznacz” was chosen or put down: the link lines show again or go. */
  marksAgain(): void;
}

/**
 * „Zaznacz” of the Obiekty stage: the tool on the map, and its block,
 * which shows the properties of one building, person, vehicle or signpost, of one landscape object,
 * shoal or animal, or the summary of several, with „Grupy” and „Używają go reguły” leading into Reguły.
 */
export function createSelectBlock(deps: SelectBlockDeps): SelectBlock {
  const { model, scope, owned, content } = deps;
  let filter: ObjectFilter = 'all';
  /** The key of the link the author left the stage by, which the way back gives the keyboard again. */
  let leftBy: string | null = null;
  const openGroup = (id: GroupId, at: string): void => {
    leftBy = at;
    deps.openGroup(id);
  };
  const links = createRuleLinks({
    words: deps.words,
    scope,
    openGroup,
    openRule(id, at) {
      leftBy = at;
      deps.openRule(id);
    },
  });
  const checks: SetChecks = {
    grounds: content.grounds,
    kinds: deps.kinds,
    buildingOn: (node) => deps.map.buildingOn(node),
    stands: (hx, hy) => deps.map.walkable(hx, hy),
    owned(unit, leaving) {
      const scoped = owned.placing.scope(unit, leaving);
      return 'refusal' in scoped ? { said: scoped.refusal } : scoped.scope;
    },
  };
  const byName = new Map(
    deps.catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry] as const] : [],
    ),
  );
  const landscapeLabel = (name: string): string => byName.get(name)?.label ?? name;
  const conditions = new Map(
    [...byName.values()].flatMap((entry) =>
      entry.level.kind === 'condition' ? [[entry.kind.name, entry.kind] as const] : [],
    ),
  );
  const deposits = new Map(
    [...byName.values()].flatMap((entry) =>
      entry.level.kind === 'amount' ? [[entry.kind.name, entry.kind] as const] : [],
    ),
  );
  const unitName = (unit: MapModel['main']['script']['units'][number]): string =>
    isOwnedUnit(unit) ? owned.names.unitName(unit) : content.speciesLabel(unit.species);
  const unitNameOf = (id: string): string | null => {
    const unit = scope.script.units.find((each) => each.id === id);
    return unit === undefined ? null : unitName(unit);
  };
  const landscapeOn = (node: number): string | null => {
    const { terrain } = scope;
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    return name === undefined ? null : landscapeLabel(name);
  };
  const herds = new Map(
    deps.catalogue.flatMap((entry): [string, HerdEntry][] =>
      entry.thing === 'herd' ? [[entry.species, entry]] : [],
    ),
  );
  const thumbs = createObjectThumbs();
  const objectProperties = createObjectProperties({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    grounds: content.grounds,
    kinds: deps.kinds,
    landscape: deps.catalogue.filter((entry): entry is LandscapeEntry => entry.thing === 'landscape'),
    shoal: deps.catalogue.find((entry): entry is ShoalEntry => entry.thing === 'shoal') ?? null,
    herds,
    speciesLabel: content.speciesLabel,
    owners: deps.owners,
    chestReward: content.chestReward,
    links,
    folds: deps.folds,
    pictures: {
      async landscape(image, entry) {
        const picture = pictureOf(entry);
        if (picture === null) return false;
        const sprite = await content.sprite(picture.name, picture.level);
        return thumbs.paint(image, `${picture.name}:${picture.level}`, sprite);
      },
      animal: (image, species) => content.animalPicture(image, species, THUMB_PX),
      shoal: (image) => paintShoal(image, content.fishPicture),
    },
    move: (thing, to) => tool.moveTo(thing, to),
    showPlace: deps.map.showPlace,
  });
  const summary = createSelectionSummary({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    kinds: deps.kinds,
    conditions,
    deposits,
    landscapeLabel,
    speciesLabel: content.speciesLabel,
    unitLabel: owned.names.unitName,
    owners: deps.owners,
    herds,
    people: owned.peopleSections,
    buildings: owned.buildingsCondition,
    links,
    folds: deps.folds,
    narrow: (category) => tool.select(ofCategory(scope, deps.kinds, tool.selected(), category)),
  });
  const tool = createSelectTool({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    map: deps.map,
    clipboard: deps.clipboard,
    kinds: deps.kinds,
    checks,
    filter: () => filter,
    selects: deps.selects,
    refusalText: (refusal) =>
      setRefusalText(deps.words, refusal, {
        landscapeLabel,
        unitName,
        ownedRefusal: (refused, building) => owned.placing.refusalText(refused, building),
        thingOn: (hx, hy) => landscapeOn(nodeIndex(scope.terrain, hx, hy)),
      }),
    unitName: unitNameOf,
    toast: deps.toast,
    isHeadquarters: deps.isHeadquarters,
    keyboardBack: () => deps.panel.focus({ preventScroll: true }),
    changed: () => show(),
  });
  const panel = createSelectPanel({
    words: deps.words.objects,
    shell: deps.words.shell,
    present: new Set(deps.catalogue.map(entrySection)),
    views: [owned.properties.element, objectProperties.element, summary.element],
    filter(next) {
      filter = next;
      show();
    },
    actions: {
      copy: () => tool.copy(),
      paste: () => tool.paste(),
      remove: () => tool.remove(),
      deselect: () => tool.deselect(),
    },
  });

  /** Names what the inspector last showed, which another selection scrolls back to its top. */
  let shownKey = '';
  const keyOf = (set: ObjectSet): string =>
    [set.units, set.nodes, set.shoals].map((ids) => [...ids].join()).join('|');
  /** The properties and the summary of what is selected, and the block's state. */
  function show(): void {
    const set = tool.selected();
    const count = setSize(set);
    const [id] = count === 1 ? set.units : [];
    const unit = id === undefined ? undefined : scope.script.units.find((each) => each.id === id);
    owned.properties.show(unit !== undefined && isOwnedUnit(unit) ? unit : null);
    marksAgain();
    objectProperties.show(count === 1 && (unit === undefined || !isOwnedUnit(unit)) ? onlyThing(set) : null);
    summary.show(set);
    const held = deps.clipboard.held;
    panel.show({
      filter,
      selected: count,
      copied:
        held === null
          ? null
          : {
              count: copiedCount(held.copied),
              from: held.source.mapId === model.meta.header.map ? null : held.source.title,
            },
      pasting: tool.pasting(),
    });
    const key = keyOf(set);
    if (key !== shownKey) panel.rewind();
    shownKey = key;
    deps.changed(count);
    // A control the selection's change took away hands the keyboard to the panel.
    const focused = document.activeElement;
    const lost =
      focused === null ||
      focused === document.body ||
      (deps.panel.contains(focused) && focused.closest('[hidden]') !== null);
    if (deps.open() && lost) deps.panel.focus({ preventScroll: true });
  }
  /** The lines of the one building's or person's links while „Zaznacz” shows its properties. */
  function marksAgain(): void {
    const set = tool.selected();
    const [id] = setSize(set) === 1 ? set.units : [];
    const unit = id === undefined ? undefined : scope.script.units.find((each) => each.id === id);
    const shown = deps.open() && !panel.element.hidden && unit !== undefined && isOwnedUnit(unit);
    owned.peopleLinks.marks(shown ? unit : null);
  }
  show();

  return {
    element: panel.element,
    marksAgain,
    tool,
    links: (unit) => links.of(unit),
    openGroup,
    nameOf(thing) {
      if (thing.kind === 'unit') return unitNameOf(thing.id) ?? thing.id;
      if (thing.kind === 'shoal') return deps.words.objects.shoal;
      return landscapeOn(thing.node) ?? '';
    },
    showThing(thing) {
      tool.select(thingSet(thing));
      const node = tool.nodeOfThing(thing);
      if (node !== null) deps.map.reveal({ x0: node.hx, x1: node.hx, y0: node.hy, y1: node.hy });
    },
    returned() {
      const key = leftBy;
      leftBy = null;
      focusFirstKey(deps.panel, key === null ? [] : [key], deps.panel);
    },
  };
}
