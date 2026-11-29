import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag } from '../../../../../i18n/index.js';
import type { PlayerChoices } from '../../players/choices.js';
import { type OwnedEntry, type OwnedKinds, ownedEntries } from '../catalogue.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options.js';
import type { Taken } from '../place-tool.js';
import type { ObjectsContent } from '../stage.js';
import { equipmentBlock, type Person, peopleHolder } from './equipment.js';
import { ownedOn } from './hit.js';
import { type OwnedNames, ownedNames } from './names.js';
import { createPeopleLinks, type PeopleLinks } from './people-links.js';
import { createOwnedPlacing, type OwnedPlacing } from './placing.js';
import { createPlacingEquipment, type PlacingEquipment } from './placing-equipment.js';
import { createOwnedProperties, type OwnedProperties, type OwnedPropertiesDeps } from './properties.js';

/** The buildings, people, vehicles and signposts of the Obiekty stage. */
export interface OwnedUnits {
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly properties: OwnedProperties;
  /** The home and workplace links, whose lines the selection draws. */
  readonly peopleLinks: PeopleLinks;
  /** The goods „Postaw” gives the people it places. */
  readonly placingEquipment: PlacingEquipment;
  /** „Wyposażenie” of the selected `people`, each pick one undo step for all of them; nothing where
   *  none of them takes equipment. */
  peopleEquipment(people: readonly Person[]): HTMLElement[];
  /** What Alt + click takes of the unit on node `(hx, hy)`: its kind, slug, people, owner and a person's
   *  equipment; null for none. */
  takenAt(hx: number, hy: number): Omit<Extract<Taken, { thing: 'owned' }>, 'thing'> | null;
}

export interface OwnedUnitsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly choices: PlayerChoices;
  readonly content: Pick<
    ObjectsContent,
    'vehicles' | 'vehicleName' | 'signpost' | 'houseLevels' | 'tribeTypes'
  >;
  readonly map: ObjectsMap;
  readonly goodIcons: GoodIconPainter;
  /** The players a unit may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** The rows „Grupy” and „Używają go reguły” of a unit's properties. */
  readonly links: OwnedPropertiesDeps['links'];
  /** A unit's typed „Pozycja”, which moves it as a drag of it does. */
  readonly move: OwnedPropertiesDeps['move'];
}

/** The catalogue's kinds of the units a seat owns: of each playable people the buildings it raises, the
 *  trades it may take up with the life stages a start's people take, and the vehicles; the signpost. */
export function ownedCatalogue(
  choices: PlayerChoices,
  content: OwnedUnitsDeps['content'],
  words: EditorMessages['objects'],
): readonly OwnedEntry[] {
  // A trade no people may take up shows under every people, as a life stage does.
  const trades = new Set(
    choices.tribes.flatMap((tribe) => choices.bansOf(tribe.slug).job.map((job) => job.slug)),
  );
  const kinds: OwnedKinds = {
    buildings: choices.tribes.flatMap((tribe) =>
      choices.buildingsOf(tribe.slug).map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })),
    ),
    people: choices.tribes.flatMap((tribe) => {
      const own = new Set(choices.bansOf(tribe.slug).job.map((job) => job.slug));
      return choices.people
        .filter(({ slug }) => own.has(slug) || !trades.has(slug))
        .map(({ slug, name }) => ({ slug, name, tribe: tribe.slug }));
    }),
    vehicles: choices.tribes.flatMap((tribe) =>
      content.vehicles.map(({ slug }) => ({
        slug,
        name: content.vehicleName(slug) ?? slug,
        tribe: tribe.slug,
      })),
    ),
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
  const peopleLinks = createPeopleLinks({ words: deps.words, scope, choices, names, placing, map, commit });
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
    links: deps.links,
    peopleLinks,
    move: deps.move,
  });
  const equipment = { words: deps.words, choices, goodIcons: deps.goodIcons };
  return {
    names,
    placing,
    properties,
    peopleLinks,
    placingEquipment: createPlacingEquipment(equipment),
    peopleEquipment(people) {
      const holder = peopleHolder(
        people,
        deps.words.objects.properties.equipment.nothing,
        () => scope.script,
        (next) =>
          commitDocumentEdit(model, deps.history, {
            stage: 'objects',
            subMap: scope.subMap,
            step: { key: 'objects.steps.equipment', params: { count: people.length } },
            swaps: [{ document: 'script', subMap: scope.subMap, base: scope.script, next, parts: ['units'] }],
          }),
      );
      return holder === null ? [] : equipmentBlock(equipment, holder);
    },
    takenAt(hx, hy) {
      const unit = ownedOn(scope, map, hx, hy);
      if (unit === null) return null;
      const owner = unit.seat === 'wild' ? null : unit.seat;
      switch (unit.kind) {
        case 'building': {
          const type = choices.houseType(unit.house, unit.level);
          const tribe = [...content.tribeTypes].find(([, typeId]) => typeId === type?.tribe)?.[0] ?? '';
          return { kind: unit.kind, slug: type?.building ?? '', tribe, owner };
        }
        case 'person':
          return { kind: unit.kind, slug: unit.job, tribe: unit.tribe, owner, equipment: unit.equipment };
        case 'vehicle':
          return { kind: unit.kind, slug: unit.vehicle, tribe: unit.tribe, owner };
        case 'signpost':
          return { kind: unit.kind, slug: '', tribe: '', owner };
      }
    },
  };
}
