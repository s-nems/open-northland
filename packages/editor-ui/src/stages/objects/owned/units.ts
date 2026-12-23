import { FEMALE_SEX, peopleOnSeat } from '@open-northland/data';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  commitUnitsEdit,
  houseOf,
  jobOfIdentity,
  type OwnedUnit,
  writtenIdentity,
} from '@open-northland/editor/objects';
import { mapTexts } from '@open-northland/editor/texts';
import { bcp47Tag, compareLabels, formatMessage } from '@open-northland/i18n';
import { type ScriptDocument, seatTribes, type TextId, type UnitId } from '@open-northland/map-format';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import type { EditorMessages } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { contentName, monsterName } from '../../../units/names.js';
import { playedPairs } from '../../../units/played.js';
import { type OwnedKinds, ownedEntries, type PersonKind } from '../catalogue/catalogue.js';
import type { OwnedEntry } from '../catalogue/entries.js';
import { PERSON_TILES, tileIdentities } from '../catalogue/people.js';
import { behaviourView, type SectionFolds, type SectionView } from '../inspector/parts.js';
import type { ObjectsMap } from '../map.js';
import type { OwnerChoice } from '../options/options.js';
import type { Taken } from '../place/take.js';
import type { ThingOn } from '../replacing.js';
import type { ObjectsContent } from '../stage.js';
import { behaviourRows, behavioursOn, peopleBehaviour } from './behaviour.js';
import { bodyBlock, type Figure, peopleBody } from './body.js';
import { buildingSwitchRows } from './building-switches.js';
import { type Building, type BuildingHealthCaptions, buildingHealthRows } from './condition.js';
import { createCrew } from './crew.js';
import { equipmentBlock, peopleHolder } from './equipment.js';
import { ownedOn } from './hit.js';
import { withGivenNames } from './identity.js';
import { professionName, weaponName } from './identity-lists.js';
import { type OwnedNames, ownedNames } from './names.js';
import { createPeopleLinks, type PeopleLinks } from './people-links.js';
import { createOwnedPlacing, type OwnedPlacing } from './placing.js';
import { takenKit } from './placing-kit.js';
import { createOwnedProperties, type OwnedProperties, type OwnedPropertiesDeps } from './properties.js';

/** The buildings, people, monsters, vehicles and signposts of the Obiekty stage. */
export interface OwnedUnits {
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly properties: OwnedProperties;
  /** The home and workplace links, whose lines the selection draws. */
  readonly peopleLinks: PeopleLinks;
  /** „Cechy” and „Wyposażenie” of the selected `people`, the monsters among them holding no goods, each
   *  edit one undo step for all of them. */
  peopleSections(people: readonly Figure[]): SectionView[];
  /** The own pool, the condition, the hold on their tier and the stock limit of the selected `buildings`,
   *  the first two under `captions`, an edit one undo step for all of them; none for no building. */
  buildingsRows(buildings: readonly Building[], captions: BuildingHealthCaptions): HTMLElement[];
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
 *  playable people the persons it offers, each on his tile, its heroes, and the vehicles; the monsters
 *  and the signpost. */
export function ownedCatalogue(
  choices: PlayerChoices,
  content: OwnedUnitsDeps['content'],
  words: EditorMessages,
  setNames: ReadonlyMap<string, string>,
): readonly OwnedEntry[] {
  const wonders = new Set(choices.wonders.map(({ slug }) => slug));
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
    // Every people's tiles before the heroes, whom the switch does not narrow.
    persons: [
      ...choices.tribes.flatMap((tribe) => personKinds(choices, words, tribe.slug)),
      ...choices.tribes.flatMap((tribe) => heroKinds(choices, tribe.slug)),
    ],
    monsters: choices.monsters.map((monster) => ({
      slug: monster.species,
      name: monsterName(words, monster),
      tribe: monster.tribe,
    })),
    vehicles: choices.tribes.flatMap((tribe) =>
      content.vehicles.map(({ slug }) => ({
        slug,
        name: content.vehicleName(slug) ?? slug,
        tribe: tribe.slug,
      })),
    ),
    signpost: content.signpost,
    peopleName,
  };
  return ownedEntries(kinds, words.objects, bcp47Tag());
}

/**
 * The persons people `tribe` offers on its tiles, each by the name of the job the content plays him as,
 * in the order of the tiles' lists. A tile's pick names him by the tile and the list's entry, „Osadnik:
 * Kowal”, a child by his own name, as a person alone on his tile is.
 */
function personKinds(choices: PlayerChoices, words: EditorMessages, tribe: string): PersonKind[] {
  const own = words.objects;
  const tiles = tileIdentities(choices.offersOf(tribe));
  const jobs = PERSON_TILES.flatMap((tile) =>
    tiles[tile].flatMap((identity) => {
      const job = jobOfIdentity(identity, choices.played, tribe);
      return job === undefined
        ? []
        : [{ tile, identity, job, name: contentName(words, choices, 'job', job) }];
    }),
  );
  // A name another job of the people shares, as the game's two babies, takes the sex beside it.
  const shared = new Map<string, number>();
  for (const { name } of jobs) shared.set(name, (shared.get(name) ?? 0) + 1);
  const persons = jobs.map(({ tile, identity, job, name }): PersonKind => {
    const named =
      (shared.get(name) ?? 0) > 1
        ? formatMessage(own.stageSex[identity.sex === FEMALE_SEX ? 'female' : 'male'], { name })
        : name;
    const alone = jobs.filter((each) => each.tile === tile).length === 1;
    const pick =
      tile === 'soldier'
        ? weaponName({ words, choices }, identity.weapon)
        : tile === 'settler'
          ? professionName({ words, choices }, identity.profession)
          : null;
    const picked =
      alone || pick === null ? named : formatMessage(own.pickedPerson, { tile: own.personTiles[tile], pick });
    return { slug: job, name: named, tribe, person: { identity, tile, picked } };
  });
  return persons;
}

/** The heroes people `tribe` draws with their own figure, each on a tile of his own. */
function heroKinds(choices: PlayerChoices, tribe: string): PersonKind[] {
  return choices.heroesOf(tribe).flatMap(({ slug, name }): PersonKind[] => {
    const identity = choices.played.identityOf(slug);
    return identity === undefined
      ? []
      : [{ slug, name, tribe, person: { identity: writtenIdentity(identity), tile: null, picked: name } }];
  });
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
                rows: equipmentBlock(equipment, holder),
              },
            ]),
      ];
    },
    buildingsRows(buildings, captions) {
      const commit = (
        next: ScriptDocument,
        step: 'buildingHitpoints' | 'buildingCondition' | 'buildingNoUpgrade' | 'buildingNoStockLimit',
      ) =>
        commitUnitsEdit(
          model,
          deps.history,
          scope,
          { key: `objects.steps.${step}`, params: { count: buildings.length } },
          next,
        );
      const rowsDeps = { words: deps.words, choices };
      const script = () => scope.script;
      return [
        ...buildingHealthRows(rowsDeps, buildings, captions, script, (next, step) =>
          commit(next, step === 'hitpoints' ? 'buildingHitpoints' : 'buildingCondition'),
        ),
        ...buildingSwitchRows(rowsDeps, buildings, script, (next, flag) =>
          commit(next, flag === 'noUpgrade' ? 'buildingNoUpgrade' : 'buildingNoStockLimit'),
        ),
      ];
    },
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
