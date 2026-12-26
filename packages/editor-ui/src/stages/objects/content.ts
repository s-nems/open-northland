import type { UiString } from '@open-northland/content/gui/gfx';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { buildingLabelsFromContent, creatureName } from '@open-northland/content/labels';
import { mapGroundTable } from '@open-northland/content/map/ground';
import { wallCoverNames, wallPostNames } from '@open-northland/content/map/palisade-rows';
import {
  buildingLooks,
  type ContentSet,
  type FootprintCell,
  footprintCellMaxAbsDx,
  type LandscapeBlockArea,
  levelBlockAreaCells,
  type PeopleIndex,
  peopleIndex,
  peopleTable,
} from '@open-northland/data';
import {
  listedLevels,
  OBJECT_SECTIONS,
  ownAssortments,
  packAssortments,
} from '@open-northland/editor/objects';
import { bcp47Tag, messages } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { chestRewardLabel } from '@open-northland/world/game/chest-reward';
import { vehicleTitle } from '@open-northland/world/game/names';
import { createGoodIconPainter } from '@open-northland/world-view/art/good-art';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import {
  createKnowledgeArt,
  createUnitPictures,
  type UnitPictures,
} from '@open-northland/world-view/knowledge/art';
import type { EditorMessages } from '../../i18n/index.js';
import type { DrawnLandscape } from '../../view/landscape.js';
import { objectMeasure, woodTrees } from './amounts.js';
import { assortmentEntries } from './catalogue/assortments.js';
import { objectCatalogue, unitEntries } from './catalogue/catalogue.js';
import { type CatalogueEntry, entrySection } from './catalogue/entries.js';
import type { ChestRewardKind } from './options/chest-choices.js';
import type { ObjectsContent } from './stage.js';

/** The group of „Zawartość skrzyni” each kind of the game's chest rewards is listed under: a workshop's
 *  paper among the papers. */
const REWARD_GROUP: Readonly<
  Record<Exclude<ReturnType<typeof systems.resolveChestReward>['kind'], 'nothing'>, ChestRewardKind>
> = {
  goods: 'goods',
  paper: 'papers',
  workshop: 'papers',
  settlers: 'settlers',
  animals: 'animals',
  vehicle: 'vehicles',
};

/** What the stage reads of the content alone, whatever map it shows. */
type ReadContent = Omit<ObjectsContent, 'sprite'>;

/** What was read last of each content, and what of the game's texts it was read in. */
const contentRead = new WeakMap<
  ContentSet,
  {
    readonly ir: ContentIr;
    readonly uiString: UiString;
    readonly words: EditorMessages['objects'];
    readonly read: ReadContent;
  }
>();

/** What the Obiekty stage reads of the content and of the map's drawn landscape. The content is read once
 *  for every view of it, as each switch to a sub-map and back makes one. */
export function objectsContent(
  ir: ContentIr,
  content: ContentSet,
  uiString: UiString,
  landscape: Pick<DrawnLandscape, 'sprite'>,
  words: EditorMessages['objects'],
): ObjectsContent {
  let held = contentRead.get(content);
  if (held === undefined || held.ir !== ir || held.uiString !== uiString || held.words !== words) {
    held = { ir, uiString, words, read: readContent(ir, content, uiString, words) };
    contentRead.set(content, held);
  }
  return { ...held.read, sprite: (name, level) => landscape.sprite(name, level) };
}

/** A chest's reward names a paper as the game would hand it out with papers allowed. */
function readContent(
  ir: ContentIr,
  content: ContentSet,
  uiString: UiString,
  words: EditorMessages['objects'],
): ReadContent {
  let buildings: ReadonlyMap<number, string> | null = null;
  let units: UnitPictures | null = null;
  const unitPictures = (): UnitPictures => (units ??= createUnitPictures(ir));
  let played: PeopleIndex | null = null;
  const personPicture = (image: HTMLImageElement, slug: string, tribe: number, boxPx: number): boolean => {
    const job = content.jobs.find((row) => row.id === slug);
    return job !== undefined && unitPictures().person(image, job.typeId, tribe, boxPx);
  };
  const naming = {
    content,
    uiString,
    buildingLabel: (typeId: number) => {
      buildings ??= buildingLabelsFromContent(content);
      return buildings.get(typeId);
    },
    papersBanned: () => false,
  };
  const kinds = objectCatalogue({ ir, content, uiString }, words, bcp47Tag());
  // The animals and the swarm fish as the Knowledge window and the goods draw them, from the game's art.
  const goodIcon = createGoodIconPainter(null, content);
  const art = createKnowledgeArt({ ir, goodIcon });
  const fishGood = content.goods.find((good) => good.typeId === systems.fishGoodOf(content))?.id;
  const labels = new Map(kinds.map((entry) => [entry.kind.name, entry.label]));
  const graphics = new Map(kinds.map((entry) => [entry.kind.name, entry]));
  const landscapeKinds = new Map(kinds.map((entry) => [entry.kind.name, entry.kind]));
  const speciesLabel = (species: string): string => {
    const tribe = content.tribes.find((row) => row.id === species);
    return tribe === undefined ? species : creatureName(content, tribe.typeId);
  };
  const ours = ownAssortments(landscapeKinds);
  const sets = [...ours, ...packAssortments(content.landscapeGroups, landscapeKinds, ours)];
  // The animals and the shoal after the deposits, as the tree stands.
  const order = (entry: CatalogueEntry): number => OBJECT_SECTIONS.indexOf(entrySection(entry));
  const catalogue = [...kinds, ...unitEntries(content, words, bcp47Tag())].sort(
    (a, b) => order(a) - order(b),
  );
  const tribeTypes = new Map(content.tribes.map((tribe) => [tribe.id, tribe.typeId]));
  const looks = buildingLooks(content);
  const names = new Map(
    content.landscapeGfx.flatMap(({ index, editName }) =>
      editName === undefined ? [] : [[index, editName]],
    ),
  );
  return {
    catalogue,
    sets: assortmentEntries(sets, graphics, words, speciesLabel, bcp47Tag()),
    listedLevels: listedLevels(content.landscapeGroups, landscapeKinds),
    grounds: mapGroundTable(ir),
    measure: objectMeasure(kinds, woodTrees(ir, content.goods)),
    chestReward(kind, contents) {
      const reward = systems.resolveChestReward(content, kind, contents).kind;
      const label = chestRewardLabel(naming, kind, contents);
      return reward === 'nothing' || label === null ? null : { kind: REWARD_GROUP[reward], label };
    },
    graphicLabel: (index) => labels.get(names.get(index) ?? '') ?? null,
    graphicName: (index) => names.get(index) ?? null,
    graphicCells: graphicCells(content),
    landscapeReach: landscapeReach(content),
    speciesLabel,
    animalPicture(image, species, boxPx) {
      const tribe = content.tribes.find((row) => row.id === species);
      return tribe !== undefined && art.animalPicture(image, tribe.typeId, boxPx);
    },
    fishPicture(frame, boxPx) {
      if (fishGood !== undefined) goodIcon(frame, fishGood, boxPx);
    },
    vehicleName(slug) {
      const vehicle = content.vehicles.find((row) => row.id === slug);
      return vehicle === undefined ? null : vehicleTitle(content, vehicle.typeId);
    },
    vehicles: content.vehicles.map((row) => ({ slug: row.id, sails: systems.isShipVehicle(row) })),
    signpost: messages().hud.signpost,
    linePosts: wallPostNames(ir),
    wallCover: wallCoverNames(ir),
    tribeTypes,
    nationEmblem(tribe) {
      const typeId = tribeTypes.get(tribe);
      return typeId === undefined ? null : tribeEmblem(typeId, 'editor-objects__emblem');
    },
    housePicture(image, house, boxPx) {
      const look = looks.resolve(house);
      if ('miss' in look) return false;
      const { typeId, tribeId: tribe, editName, level } = look;
      return unitPictures().house(image, { typeId, tribe, editName, level }, boxPx);
    },
    ownedPicture(image, kind, slug, people, boxPx) {
      const tribe = tribeTypes.get(people);
      switch (kind) {
        case 'person':
          return tribe !== undefined && personPicture(image, slug, tribe, boxPx);
        case 'monster': {
          played ??= peopleIndex(peopleTable(content));
          const pair = played.played({ species: slug }, undefined);
          const monsterTribe = 'miss' in pair ? undefined : tribeTypes.get(pair.tribe);
          return (
            !('miss' in pair) &&
            monsterTribe !== undefined &&
            personPicture(image, pair.job, monsterTribe, boxPx)
          );
        }
        case 'vehicle': {
          const vehicle = content.vehicles.find((row) => row.id === slug);
          return (
            vehicle !== undefined &&
            tribe !== undefined &&
            unitPictures().vehicle(image, vehicle.typeId, tribe, boxPx)
          );
        }
        case 'signpost':
          return unitPictures().signpost(image, boxPx);
      }
    },
  };
}

/** The walk and build cells of a landscape graphic's rows up to `level`, as the world stamps a placement
 *  of it. */
const cellsUpTo = (
  graphic: {
    readonly walkBlockAreas: readonly LandscapeBlockArea[];
    readonly buildBlockAreas: readonly LandscapeBlockArea[];
  },
  level: number,
): FootprintCell[] => [
  ...levelBlockAreaCells(graphic.walkBlockAreas, level),
  ...levelBlockAreaCells(graphic.buildBlockAreas, level),
];

/** The cells a placement of the landscape graphic of content index `index` at `level` blocks or keeps
 *  clear, each graphic and level read once. */
function graphicCells(content: ContentSet): ObjectsContent['graphicCells'] {
  const graphics = new Map(content.landscapeGfx.map((graphic) => [graphic.index, graphic]));
  const read = new Map<string, readonly FootprintCell[]>();
  return (index, level) => {
    const key = `${index}:${level}`;
    const held = read.get(key);
    if (held !== undefined) return held;
    const graphic = graphics.get(index);
    const cells = graphic === undefined ? [] : cellsUpTo(graphic, level);
    read.set(key, cells);
    return cells;
  };
}

/** How far, in nodes, the walk or build cells of any landscape graphic of `content` reach from its own
 *  node at any level, on either parity of its row. */
function landscapeReach(content: ContentSet): number {
  let reach = 0;
  for (const graphic of content.landscapeGfx)
    for (const cell of cellsUpTo(graphic, Number.POSITIVE_INFINITY))
      reach = Math.max(reach, footprintCellMaxAbsDx(cell), Math.abs(cell.dy));
  return reach;
}
