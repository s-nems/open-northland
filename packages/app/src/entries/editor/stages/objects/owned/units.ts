import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { eraseObjects, type OwnedUnit } from '@open-northland/editor/objects';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag } from '../../../../../i18n/index.js';
import type { PlayerChoices } from '../../players/choices.js';
import { type OwnedEntry, type OwnedKinds, ownedEntries } from '../catalogue.js';
import { askAboutGroups } from '../group-question.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options.js';
import type { Taken } from '../place-tool.js';
import type { ObjectsContent } from '../stage.js';
import { ownedOn } from './hit.js';
import { type OwnedNames, ownedNames } from './names.js';
import { createOwnedPlacing, type OwnedPlacing } from './placing.js';
import { createOwnedProperties, type OwnedProperties, type OwnedPropertiesDeps } from './properties.js';
import { createSelectTool, type SelectTool } from './select-tool.js';

/** The buildings, people, vehicles and signposts of the Obiekty stage (UI.md „Budynki i ludzie”). */
export interface OwnedUnits {
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly properties: OwnedProperties;
  /** „Zaznacz” on the map. */
  readonly select: SelectTool;
  /** What Alt + click takes of the unit on node `(hx, hy)`: its kind, slug and owner; null for none. */
  takenAt(hx: number, hy: number): Omit<Extract<Taken, { thing: 'owned' }>, 'thing'> | null;
  /** Take `unit` off the map with the links to it, after asking where that loses more than the unit. */
  remove(unit: OwnedUnit): void;
}

export interface OwnedUnitsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly choices: PlayerChoices;
  readonly content: Pick<ObjectsContent, 'vehicles' | 'vehicleName' | 'signpost' | 'houseLevels'>;
  readonly map: ObjectsMap;
  readonly goodIcons: GoodIconPainter;
  /** The players a unit may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** A question closed: the keyboard goes back to the panel. */
  readonly keyboardBack: () => void;
  /** Esc or the right button with nothing selected put „Zaznacz” down. */
  readonly putDown: () => void;
}

/** The catalogue's kinds of „Budynki i ludzie”: the buildings any playable tribe raises, the trades and
 *  life stages a start's people take, the vehicles, the signpost. */
export function ownedCatalogue(
  choices: PlayerChoices,
  content: OwnedUnitsDeps['content'],
  words: EditorMessages['objects'],
): readonly OwnedEntry[] {
  const buildings = new Map<string, string>();
  for (const tribe of choices.tribes)
    for (const building of choices.buildingsOf(tribe.slug)) buildings.set(building.slug, building.name);
  const kinds: OwnedKinds = {
    buildings: [...buildings].map(([slug, name]) => ({ slug, name })),
    people: choices.people.map(({ slug, name }) => ({ slug, name })),
    vehicles: content.vehicles.map(({ slug }) => ({ slug, name: content.vehicleName(slug) ?? slug })),
    signpost: content.signpost,
  };
  return ownedEntries(kinds, words, bcp47Tag());
}

export function createOwnedUnits(deps: OwnedUnitsDeps): OwnedUnits {
  const { model, scope, choices, content, map } = deps;
  const names = ownedNames({
    words: deps.words,
    choices,
    vehicleName: content.vehicleName,
    signpost: content.signpost,
  });
  const sails = new Map(content.vehicles.map((vehicle) => [vehicle.slug, vehicle.sails]));
  const placing = createOwnedPlacing({
    words: deps.words,
    scope,
    choices,
    names,
    sails: (vehicle) => sails.get(vehicle) === true,
    world: () => map.world(),
  });
  const commit: OwnedPropertiesDeps['commit'] = (next, step, unit, placed = []) => {
    commitDocumentEdit(model, deps.history, {
      stage: 'objects',
      subMap: scope.subMap,
      step: { key: `objects.properties.steps.${step}`, params: { kind: names.unitName(unit) } },
      swaps: [{ document: 'script', subMap: scope.subMap, base: scope.script, next, parts: ['units'] }],
    });
    if (placed.length > 0) map.units.hold(placed);
  };
  const remove = (unit: OwnedUnit): void => {
    const step = {
      name: { key: 'objects.properties.steps.remove', params: { kind: names.unitName(unit) } },
      stage: 'objects',
    } as const;
    askAboutGroups({
      words: deps.words,
      scope,
      erased: { nodes: new Set(), shoals: new Set(), units: new Set([unit.id]) },
      count: 1,
      scale: map.scale(),
      erase: (erased) => eraseObjects(model, deps.history, scope.subMap, erased, step),
      closed: deps.keyboardBack,
    });
  };
  const properties = createOwnedProperties({
    words: deps.words,
    scope,
    choices,
    names,
    placing,
    goodIcons: deps.goodIcons,
    owners: deps.owners,
    houseLevels: content.houseLevels,
    commit,
    remove,
    deselect: () => select.select(null),
  });
  const select = createSelectTool({
    words: deps.words.objects,
    model,
    scope,
    map,
    properties,
    putDown: deps.putDown,
  });
  return {
    names,
    placing,
    properties,
    select,
    takenAt(hx, hy) {
      const unit = ownedOn(scope, map, hx, hy);
      if (unit === null) return null;
      const slug =
        unit.kind === 'building'
          ? (choices.houseType(unit.house, unit.level)?.building ?? '')
          : unit.kind === 'person'
            ? unit.job
            : unit.kind === 'vehicle'
              ? unit.vehicle
              : '';
      return { kind: unit.kind, slug, owner: unit.seat === 'wild' ? null : unit.seat };
    },
    remove,
  };
}
