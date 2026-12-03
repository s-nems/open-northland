import { peopleOnSeat } from '@open-northland/data';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { commitUnitsEdit, houseOf, type OwnedUnit } from '@open-northland/editor/objects';
import { mapTexts } from '@open-northland/editor/texts';
import { type ScriptDocument, seatTribes, type TextId, type UnitId } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, compareLabels, formatMessage } from '../../../../i18n/index.js';
import type { NamedSlug, PlayerChoices } from '../../../units/choices.js';
import { monsterName } from '../../../units/names.js';
import { playedPairs } from '../../../units/played.js';
import { type OwnedKinds, ownedEntries, type PeopleKind } from '../catalogue/catalogue.js';
import type { OwnedEntry } from '../catalogue/entries.js';
import { behaviourView, type SectionFolds, type SectionView } from '../inspector/parts.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options/options.js';
import type { Taken } from '../place/take.js';
import type { ThingOn } from '../replacing.js';
import type { ObjectsContent } from '../stage.js';
import { behaviourRows, behavioursOn, peopleBehaviour } from './behaviour.js';
import { bodyBlock, type Figure, peopleBody } from './body.js';
import { type Building, buildingConditionRow } from './condition.js';
import { createCrew } from './crew.js';
import { equipmentBlock, peopleHolder } from './equipment.js';
import { ownedOn } from './hit.js';
import { withGivenNames } from './identity.js';
import { type OwnedNames, ownedNames } from './names.js';
import { createPeopleLinks, type PeopleLinks } from './people-links.js';
import { createOwnedPlacing, type OwnedPlacing } from './placing.js';
import { createPlacingKit, type PlacingKit, takenKit } from './placing-kit.js';
import { createOwnedProperties, type OwnedProperties, type OwnedPropertiesDeps } from './properties.js';

/** The buildings, people, monsters, vehicles and signposts of the Obiekty stage. */
export interface OwnedUnits {
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly properties: OwnedProperties;
  /** The home and workplace links, whose lines the selection draws. */
  readonly peopleLinks: PeopleLinks;
  /** What „Postaw” gives the people it places of their own. */
  readonly placingKit: PlacingKit;
  /** „Cechy” and „Wyposażenie” of the selected `people`, the monsters among them holding no goods, each
   *  edit one undo step for all of them. */
  peopleSections(people: readonly Figure[]): SectionView[];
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
  /** Each building set's name by its id. */
  readonly setNames: ReadonlyMap<string, string>;
  readonly content: Pick<
    ObjectsContent,
    'vehicles' | 'vehicleName' | 'signpost' | 'tribeTypes' | 'ownedPicture' | 'housePicture'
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

/** The catalogue's kinds of the units a seat owns: the building types of every building set; of each
 *  playable people the soldier classes and the other trades it may take up, the life stages and its
 *  heroes, and the vehicles; the monsters and the signpost. A soldier class is a trade whose people fight
 *  by it. */
export function ownedCatalogue(
  choices: PlayerChoices,
  content: OwnedUnitsDeps['content'],
  words: EditorMessages['objects'],
  setNames: ReadonlyMap<string, string>,
): readonly OwnedEntry[] {
  // A trade no people may take up shows under every people, as a life stage does.
  const trades = new Set(
    choices.tribes.flatMap((tribe) => choices.tradesOf(tribe.slug).map((job) => job.slug)),
  );
  const stages = new Set(choices.lifeStages.map(({ slug }) => slug));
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
      const own = new Set(choices.tradesOf(tribe.slug).map((job) => job.slug));
      return choices.people
        .filter(
          ({ slug }) =>
            !stages.has(slug) && soldier(slug) === soldiers && (own.has(slug) || !trades.has(slug)),
        )
        .map(({ slug, name }) => ({ slug, name, tribe: tribe.slug }));
    });
  const ofEvery = (rows: readonly NamedSlug[]): PeopleKind[] =>
    choices.tribes.flatMap((tribe) => rows.map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })));
  const peopleName = (tribe: string): string => choices.name('tribe', tribe) ?? tribe;
  // A set of a people the switch lacks shows under every people, as a set every nation shares does.
  const playable = new Set(choices.tribes.map(({ slug }) => slug));
  const kinds: OwnedKinds = {
    buildings: choices.buildingSets.flatMap((set) =>
      choices.typesIn(set.id).flatMap((slug) => {
        const house = choices.houseIn(set.id, slug);
        if (house === undefined) return [];
        return [
          {
            slug,
            name: choices.name('houseType', slug) ?? slug,
            tribe: set.nation !== undefined && playable.has(set.nation) ? set.nation : '',
            house,
            looks: choices.looksOf(house).length,
            setName: setNames.get(set.id) ?? set.id,
            wonder: wonders.has(slug),
          },
        ];
      }),
    ),
    soldiers: tradesOf(true),
    people: tradesOf(false),
    stages: ofEvery(lifeStages),
    heroes: choices.tribes.flatMap((tribe) =>
      choices.heroesOf(tribe.slug).map(({ slug, name }) => ({ slug, name, tribe: tribe.slug })),
    ),
    monsters: choices.monsters.map((monster) => ({
      slug: monster.species,
      name: monsterName({ objects: words }, monster),
      tribe: monster.tribe,
    })),
    vehicles: ofEvery(
      content.vehicles.map(({ slug }) => ({ slug, name: content.vehicleName(slug) ?? slug })),
    ),
    signpost: content.signpost,
    peopleName,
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
    commitUnitsEdit(
      model,
      deps.history,
      scope,
      { key: `objects.properties.steps.${step}`, params: { kind: names.unitName(unit) } },
      next,
    );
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
  const peopleLinks = createPeopleLinks({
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
    peopleLinks,
    commit,
    select: deps.select,
  });
  /** The people of the seat that owns `unit`, which a unit that names none is of. */
  const seatTribe = (unit: OwnedUnit): string | undefined => seatTribes(scope.script)(unit.seat);
  const picture = (image: HTMLImageElement, unit: OwnedUnit): boolean => {
    switch (unit.kind) {
      case 'building':
        return content.housePicture(image, unit, HEADER_ART_PX);
      case 'person':
      case 'monster': {
        // A man of no people is drawn nowhere.
        const pair = playedPairs(scope.script, choices.played)(unit);
        return (
          pair !== undefined && content.ownedPicture(image, 'person', pair.job, pair.tribe, HEADER_ART_PX)
        );
      }
      case 'vehicle': {
        const tribe = peopleOnSeat(unit.tribe, seatTribe(unit)) ?? '';
        return content.ownedPicture(image, unit.kind, unit.vehicleType, tribe, HEADER_ART_PX);
      }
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
    housePicture: content.housePicture,
    setNames: deps.setNames,
    owners: deps.owners,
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
        commitUnitsEdit(
          model,
          deps.history,
          scope,
          { key: `objects.steps.${step}`, params: { count: people.length } },
          next,
        );
      const behaviours = peopleBehaviour(
        people,
        choices,
        () => scope.script,
        (next) => commitPeople(next, 'behaviour'),
      );
      // A monster fights with what its body has, and holds no goods.
      const holder = peopleHolder(
        people.filter((figure) => figure.kind === 'person'),
        choices,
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
          commitUnitsEdit(
            model,
            deps.history,
            scope,
            { key: 'objects.steps.buildingCondition', params: { count: buildings.length } },
            next,
          ),
      ),
    takenAt(hx, hy) {
      const unit = ownedOn(scope, map, hx, hy);
      if (unit === null) return null;
      const owner = unit.seat;
      switch (unit.kind) {
        case 'building': {
          const tribe = choices.houseNation(unit) ?? '';
          return { kind: unit.kind, slug: unit.houseType, tribe, owner, house: houseOf(unit) };
        }
        case 'person': {
          const pair = playedPairs(scope.script, choices.played)(unit);
          if (pair === undefined) return null;
          return { kind: 'person', slug: pair.job, tribe: pair.tribe, owner, kit: takenKit(unit) };
        }
        case 'monster': {
          const monster = choices.monsters.find((each) => each.species === unit.species);
          if (monster === undefined) return null;
          return { kind: 'monster', slug: unit.species, tribe: monster.tribe, owner, kit: takenKit(unit) };
        }
        case 'vehicle':
          return {
            kind: unit.kind,
            slug: unit.vehicleType,
            tribe: peopleOnSeat(unit.tribe, seatTribe(unit)) ?? '',
            owner,
          };
        case 'signpost':
          return { kind: unit.kind, slug: '', tribe: '', owner };
      }
    },
  };
}
