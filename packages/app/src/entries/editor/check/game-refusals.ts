import {
  type DecodedTerrain,
  type MapContentNames,
  type MapDocuments,
  type MapRefusal,
  mapStageRefusals,
  type StageRefusals,
  type SubMapId,
} from '@open-northland/data/map-format';
import { decodedTerrainOf, type MapModel, type ModelPart, type StageId } from '@open-northland/editor/model';

/** The parts whose change can change a terrain's place in the check: its size and its object names. */
const TERRAIN_PARTS: ReadonlySet<ModelPart> = new Set(['terrain', 'objects']);

/** The script's lists the Gracze stage edits; every other list of the script is a rule's. */
const PLAYERS_LISTS: ReadonlySet<string> = new Set([
  'seats',
  'relations',
  'relationLocks',
  'lobby',
  'computer',
  'start',
  'families',
  'units',
]);

/** The stage of the editor where the author fixes `refusal`: the one that edits the value it names. */
export function refusalStageOf(refusal: MapRefusal): StageId {
  const [list] = refusal.path;
  switch (refusal.document) {
    case 'terrain':
      return list === 'objects' ? 'objects' : 'terrain';
    case 'script':
      return typeof list === 'string' && PLAYERS_LISTS.has(list) ? 'players' : 'rules';
    case 'meta':
    case 'strings':
    case 'briefing':
      return 'texts';
    case null:
      return 'check';
  }
}

/** What the game refuses the open map for, as a start reads its documents, kept up with its changes. */
export interface GameRefusals {
  /** Every stage that refuses the map, in stage order, each with its first reasons. */
  current(): readonly StageRefusals[];
  /** The model changed the named parts: the next `current` reads them again. */
  changed(parts: readonly ModelPart[]): void;
}

/**
 * The game's stages after the shape stage over the open documents against the content `names`: the
 * documents parsed already, and a start refuses them for nothing earlier. A terrain is turned into the
 * format's form again only once a change touched it, which costs a pass over its lanes.
 */
export function createGameRefusals(model: MapModel, names: MapContentNames): GameRefusals {
  const terrains = new Map<SubMapId | null, DecodedTerrain>();
  let refusals: readonly StageRefusals[] | null = null;
  const terrainOf = (subMap: SubMapId | null): DecodedTerrain => {
    const scope = subMap === null ? model.main : model.subMaps.get(subMap);
    if (scope === undefined) throw new Error(`game refusals: the map has no sub-map ${subMap}`);
    let terrain = terrains.get(subMap);
    if (terrain === undefined) {
      terrain = decodedTerrainOf(scope.terrain);
      terrains.set(subMap, terrain);
    }
    return terrain;
  };
  const documents = (): MapDocuments => {
    const { main } = model;
    return {
      meta: model.meta,
      main: { terrain: terrainOf(null), script: main.script, strings: main.strings, briefing: main.briefing },
      subMaps: new Map(
        [...model.subMaps].map(([id, scope]) => [
          id,
          { terrain: terrainOf(id), script: scope.script, strings: scope.strings, briefing: scope.briefing },
        ]),
      ),
    };
  };
  return {
    current() {
      refusals ??= mapStageRefusals(documents(), null, names);
      return refusals;
    },
    changed(parts) {
      refusals = null;
      if (parts.some((part) => TERRAIN_PARTS.has(part))) terrains.clear();
    },
  };
}

/** How many reasons of `refusals` the author fixes on `stage`; the Check stage counts them all. */
export function refusalsOn(refusals: readonly StageRefusals[], stage: StageId): number {
  return refusals
    .flatMap((each) => each.refusals)
    .filter((refusal) => stage === 'check' || refusalStageOf(refusal) === stage).length;
}
