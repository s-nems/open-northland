import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { OwnedUnit } from '@open-northland/editor/objects';
import { mapTexts } from '@open-northland/editor/texts';
import type { ScriptDocument, TextId, UnitId } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, compareLabels, formatMessage } from '../../../../i18n/index.js';
import type { NamedSlug, PlayerChoices } from '../../players/choices.js';
import { type OwnedKinds, ownedEntries, type PeopleKind } from '../catalogue/catalogue.js';
import type { OwnedEntry } from '../catalogue/entries.js';
import { behaviourView, type SectionFolds, type SectionView } from '../inspector/parts.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options/options.js';
import type { Taken } from '../place/take.js';
import type { ThingOn } from '../replacing.js';
import type { ObjectsContent } from '../stage.js';
import { behaviourRows, behavioursOn, IGNORES_ORDERS, peopleBehaviour } from './behaviour.js';
import { bodyBlock, peopleBody } from './body.js';
import { type Building, buildingConditionRow } from './condition.js';
import { createCrew } from './crew.js';
import { equipmentBlock, type Person, peopleHolder, takesGoods } from './equipment.js';
import { ownedOn } from './hit.js';
import { withGivenNames } from './identity.js';
import { type OwnedNames, ownedNames } from './names.js';
import { createPeopleLinks, type PeopleLinks } from './people-links.js';
import { createOwnedPlacing, type OwnedPlacing } from './placing.js';
import { createPlacingKit, type PersonKit, type PlacingKit } from './placing-kit.js';
import { createOwnedProperties, type OwnedProperties, type OwnedPropertiesDeps } from './properties.js';

/** The buildings, people, vehicles and signposts of the Obiekty stage. */
export interface OwnedUnits {
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly properties: OwnedProperties;
  /** The home and workplace links, whose lines the selection draws. */
  readonly peopleLinks: PeopleLinks;
  /** What „Postaw” gives the people it places of their own. */
  readonly placingKit: PlacingKit;
  /** „Cechy” and „Wyposażenie” of the selected `people`, each edit one undo step for all of them. */
  peopleSections(people: readonly Person[]): SectionView[];
  /** The condition of the selected `buildings` under `caption`, an edit one undo step for all of them;
   *  null for none. */
  buildingsCondition(buildings: readonly Building[], caption: string): HTMLElement | null;
  /** Paints the game's picture of `unit` into `image`; false where it has none. */
  picture(image: HTMLImageElement, unit: OwnedUnit): boolean;
  /** What Alt + click takes of the unit on node `(hx, hy)`: its kind, slug, people, owner and a person's
   *  kit; null for none. */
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
    'vehicles' | 'vehicleName' | 'signpost' | 'houseLevels' | 'tribeTypes' | 'ownedPicture'
  >;
  readonly map: ObjectsMap;
  /** What of the documents takes a node in the world the view shows, which „Zastępuj” takes off. */
  readonly thingOn: ThingOn;
  readonly goodIcons: GoodIconPainter;
  /** Which sections of the inspector the author folded. */
  readonly folds: SectionFolds;
  /** The players a unit may belong to. */
  readonly owners: () => readonly OwnerChoice[];
  /** Select unit `id`, as a click on it would. */
  readonly select: (id: UnitId) => void;
  /** The section „Skrypty” of a unit's properties. */
  readonly links: OwnedPropertiesDeps['links'];
  readonly clothing: OwnedPropertiesDeps['clothing'];
  readonly openGroup: OwnedPropertiesDeps['openGroup'];
  /** A unit's typed „Pozycja”, which moves it as a drag of it does. */
  readonly move: OwnedPropertiesDeps['move'];
  /** Open text `text`'s row in Teksty i pliki, leaving the way back here. */
  readonly openText: (text: TextId) => void;
}

/** The catalogue's kinds of the units a seat owns: of each playable people the buildings it raises, the
 *  soldier classes and the other trades it may take up, the life stages and its heroes, and the vehicles;
 *  the wonders, the monsters and the signpost. A soldier class is a trade whose people fight by it. */
export function ownedCatalogue(
  choices: PlayerChoices,
  content: OwnedUnitsDeps['content'],
  words: EditorMessages['objects'],
): readonly OwnedEntry[] {
  // A trade no people may take up shows under every people, as a life stage does.
  const trades = new Set(
    choices.tribes.flatMap((tribe) => choices.bansOf(tribe.slug).job.map((job) => job.slug)),
  );
  const stages = new Set(choices.lifeStages.map(({ slug }) => slug));
  // A wonder stands apart as the building of the people its records draw it for, not under each people.
  const wonders = new Set(choices.wonders.map(({ slug }) => slug));
  // A life stage whose name another shares, as the game's two babies, takes its sex beside the name.
  const stageNames = new Map<string, number>();
  for (const { name } of choices.lifeStages) stageNames.set(name, (stageNames.get(name) ?? 0) + 1);
  const lifeStages = choices.lifeStages.map(({ slug, name }) => ({
    slug,
    name:
      (stageNames.get(name) ?? 0) > 1
        ? formatMessage(words.stageSex[systems.isFemaleJobId(slug) ? 'female' : 'male'], { name })
        : name,
  }));
  const soldier = (slug: string): boolean => choices.equipment.wearer(slug) === 'fighter';
  /** The soldier classes, or the other trades, each people may take up. */
  const tradesOf = (soldiers: boolean): PeopleKind[] =>
    choices.tribes.flatMap((tribe) => {
      const own = new Set(choices.bansOf(tribe.slug).job.map((job) => job.slug));
      return choices.people
        .filter(
          ({ slug }) =>
            !stages.has(slug) && soldier(slug) === soldiers && (own.has(slug) || !trades.has(slug)),
        )
        .map(({ slug, name }) => ({ slug, name, tribe: tribe.slug }));
    });
  const ofEvery = (rows: readonly NamedSlug[]): PeopleKind[] =>
    choices.tribes.flatMap((tribe) => rows.map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })));
  const kinds: OwnedKinds = {
    buildings: choices.tribes.flatMap((tribe) =>
      choices
        .buildingsOf(tribe.slug)
        .filter(({ slug }) => !wonders.has(slug))
        .map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })),
    ),
    wonders: choices.wonders,
    soldiers: tradesOf(true),
    people: tradesOf(false),
    stages: ofEvery(lifeStages),
    heroes: choices.tribes.flatMap((tribe) =>
      choices.heroesOf(tribe.slug).map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })),
    ),
    monsters: choices.monsters.map(({ tribe, job, name }) => ({ slug: job, name, tribe })),
    vehicles: ofEvery(
      content.vehicles.map(({ slug }) => ({ slug, name: content.vehicleName(slug) ?? slug })),
    ),
    signpost: content.signpost,
    peopleName: (tribe) => choices.name('tribe', tribe) ?? tribe,
  };
  return ownedEntries(kinds, words, bcp47Tag());
}

/** The side of the picture in an inspector's header, in design px. An editor design value. */
const HEADER_ART_PX = 44;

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
    language: () => model.meta.language,
    choices,
    names,
    sails: (vehicle) => sails.get(vehicle) === true,
    world: () => map.world(),
    thingOn: deps.thingOn,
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
  const commitSwaps: OwnedPropertiesDeps['commitSwaps'] = (swaps, step, unit) =>
    commitDocumentEdit(model, deps.history, {
      stage: 'objects',
      subMap: scope.subMap,
      step: { key: `objects.properties.steps.${step}`, params: { kind: names.unitName(unit) } },
      swaps,
    });
  const texts = mapTexts(model);
  const compare = compareLabels();
  // The lists of a unit's people call each by the name the game gives him.
  const calling = withGivenNames(names, scope, () => model.meta.language);
  const links = createPeopleLinks({
    words: deps.words,
    scope,
    choices,
    names: calling,
    placing,
    map,
    commit,
  });
  const crew = createCrew({
    words: deps.words,
    scope,
    choices,
    names: calling,
    map,
    commit,
    select: deps.select,
  });
  // A crew's pick takes the map's click as a link's does.
  const peopleLinks: PeopleLinks = { ...links, picking: () => links.picking() || crew.picking() };
  const picture = (image: HTMLImageElement, unit: OwnedUnit): boolean => {
    switch (unit.kind) {
      case 'building': {
        const type = choices.houseType(unit.house, unit.level);
        if (type === undefined) return false;
        const tribe = choices.houseTribe(unit.house, unit.level) ?? '';
        return content.ownedPicture(image, unit.kind, type.building, tribe, HEADER_ART_PX);
      }
      case 'person':
        // A man of no people is drawn nowhere.
        return (
          unit.noPeople !== true &&
          content.ownedPicture(image, unit.kind, unit.job, unit.tribe, HEADER_ART_PX)
        );
      case 'vehicle':
        return content.ownedPicture(image, unit.kind, unit.vehicleType, unit.tribe, HEADER_ART_PX);
      case 'signpost':
        return content.ownedPicture(image, unit.kind, '', '', HEADER_ART_PX);
    }
  };
  const properties = createOwnedProperties({
    words: deps.words,
    scope,
    choices,
    names,
    placing,
    goodIcons: deps.goodIcons,
    folds: deps.folds,
    crew,
    picture,
    owners: deps.owners,
    houseLevels: content.houseLevels,
    commit,
    model,
    commitSwaps,
    languages: () => texts.languages(),
    openText: deps.openText,
    select: deps.select,
    vehicles: content.vehicles
      .map(({ slug }) => ({ slug, name: content.vehicleName(slug) ?? slug }))
      .sort((a, b) => compare(a.name, b.name)),
    links: deps.links,
    clothing: deps.clothing,
    openGroup: deps.openGroup,
    peopleLinks,
    move: deps.move,
    showPlace: map.showPlace,
  });
  const equipment = { words: deps.words, choices, goodIcons: deps.goodIcons };
  return {
    names,
    placing,
    properties,
    peopleLinks,
    placingKit: createPlacingKit(equipment),
    picture,
    peopleSections(people) {
      if (people.length === 0) return [];
      const own = deps.words.objects.properties;
      const commitPeople = (next: ScriptDocument, step: 'equipment' | 'hitpoints' | 'scale' | 'behaviour') =>
        commitDocumentEdit(model, deps.history, {
          stage: 'objects',
          subMap: scope.subMap,
          step: { key: `objects.steps.${step}`, params: { count: people.length } },
          swaps: [{ document: 'script', subMap: scope.subMap, base: scope.script, next, parts: ['units'] }],
        });
      const behaviours = peopleBehaviour(
        people,
        () => scope.script,
        (next) => commitPeople(next, 'behaviour'),
        choices.isHero,
      );
      const holder = peopleHolder(
        people.filter((person) => takesGoods(choices, person)),
        own.equipment.nothing,
        () => scope.script,
        (next) => commitPeople(next, 'equipment'),
      );
      return [
        {
          id: 'traits',
          title: own.traits,
          count: people.length,
          rows: bodyBlock(
            equipment,
            peopleBody(people, choices, () => scope.script, commitPeople),
          ),
        },
        behaviourView(own.behaviours.title, behavioursOn(behaviours), behaviourRows(deps.words, behaviours)),
        ...(holder === null
          ? []
          : [
              {
                id: 'equipment',
                title: own.equipment.title,
                ...(holder.count === undefined ? {} : { count: holder.count }),
                rows: equipmentBlock(equipment, holder, { titled: false }),
              },
            ]),
      ];
    },
    buildingsCondition: (buildings, caption) =>
      buildingConditionRow(
        { words: deps.words, choices },
        buildings,
        caption,
        () => scope.script,
        (next) =>
          commitDocumentEdit(model, deps.history, {
            stage: 'objects',
            subMap: scope.subMap,
            step: { key: 'objects.steps.buildingCondition', params: { count: buildings.length } },
            swaps: [{ document: 'script', subMap: scope.subMap, base: scope.script, next, parts: ['units'] }],
          }),
      ),
    takenAt(hx, hy) {
      const unit = ownedOn(scope, map, hx, hy);
      if (unit === null) return null;
      const owner = unit.seat;
      switch (unit.kind) {
        case 'building': {
          const type = choices.houseType(unit.house, unit.level);
          const tribe = [...content.tribeTypes].find(([, typeId]) => typeId === type?.tribe)?.[0] ?? '';
          return { kind: unit.kind, slug: type?.building ?? '', tribe, owner };
        }
        case 'person': {
          if (unit.noPeople === true) return null;
          const kit: PersonKit = {
            equipment: unit.equipment,
            hitpoints: unit.hitpoints,
            scalePct: unit.scalePct,
            behavior: unit.behavior?.filter((trait) => trait === IGNORES_ORDERS),
          };
          return { kind: unit.kind, slug: unit.job, tribe: unit.tribe, owner, kit };
        }
        case 'vehicle':
          return { kind: unit.kind, slug: unit.vehicleType, tribe: unit.tribe, owner };
        case 'signpost':
          return { kind: unit.kind, slug: '', tribe: '', owner };
      }
    },
  };
}
