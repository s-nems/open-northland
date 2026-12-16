import type { ContentSet } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import { type Simulation, systems, type TerrainMap } from '@open-northland/sim';
import { MAP_TRIBES, type SeatTribeRemap, seatedPlacements } from '../match/seat-tribes.js';
import { resolveWorldContent, type WorldContentOptions } from '../sandbox/index.js';
import { authoredCatalogExtras } from './authored-catalog.js';
import type { AuthoredWorldRows } from './authored-houses.js';
import {
  type AuthoredEntities,
  type AuthoredPlacement,
  resolveAuthoredPlacements,
} from './authored-placements.js';
import {
  enqueueFamilyLinks,
  enqueuePlacements,
  type MapScriptWorld,
  newWorldSim,
  type WorldTakeover,
} from './build.js';

/**
 * A sim on a real decoded map with no placed entities, for an imported map carrying no authored
 * `StaticObjects`. Its own trees, ore and stone still spawn as harvestable nodes afterwards; this
 * exists so a plain imported map does not get the demo cluster dropped onto its first walkable cells.
 */
export function runBareMap(
  seed: number,
  map: TerrainMap,
  options: WorldContentOptions = {},
  script: MapScriptWorld = {},
  takeover: WorldTakeover = {},
): Simulation {
  return newWorldSim(seed, map, resolveWorldContent(map, options), script, takeover);
}

/**
 * Build and run the sim for a map carrying authored entity placements: every resolvable `sethouse`
 * becomes a built building and every `sethuman` a settler at its authored cell. The content is the
 * sandbox content plus any authored type ids missing from it, so an authored map never shrinks the
 * build menu. Returns `null` when nothing resolves.
 */
export function runAuthoredMap(
  seed: number,
  ticks: number,
  map: TerrainMap,
  entities: AuthoredEntities,
  rows: AuthoredWorldRows,
  options: WorldContentOptions = {},
  script: MapScriptWorld = {},
  absentSeats: readonly number[] = [],
  seatTribes: SeatTribeRemap = MAP_TRIBES,
  takeover: WorldTakeover = {},
): Simulation | null {
  const { placements, familyLinks, skipped, droppedGoods, droppedPicks, droppedAttachments, skippedAnimals } =
    resolveAuthoredPlacements(entities, rows, map, script);
  if (placements.length === 0) return null;
  if (skipped > 0 || droppedGoods > 0 || droppedPicks > 0 || droppedAttachments > 0 || skippedAnimals > 0) {
    diag.warn(
      'content',
      `runAuthoredMap: placed ${placements.length}, skipped ${skipped} unresolvable/out-of-bounds/duplicate-anchor records and ${skippedAnimals} unplaceable animals (unresolvable species or out of bounds), dropped ${droppedGoods} unresolvable authored building goods, ${droppedPicks} unresolvable produced-good picks and ${droppedAttachments} house attachments naming no placed building`,
    );
  }

  const content = resolveWorldContent(map, options, authoredCatalogExtras(placements, rows));
  const sim = newWorldSim(seed, map, content, script, takeover);
  // The catalog above still counts an absent seat's placements, so a restore resolves the same content
  // without knowing the roster.
  const absent = new Set(absentSeats);
  // Like the absent seats, a changed seat's tribes stay out of the catalog, which a restore resolves
  // without the session.
  const seated = seatedPlacements(
    placements.filter((p) => p.owner === undefined || !absent.has(p.owner)),
    seatTribes,
  );
  enqueuePlacements(sim, options.content === undefined ? lookedInCatalog(content, rows, seated) : seated);
  enqueueFamilyLinks(sim, familyLinks);
  sim.run(ticks);
  return sim;
}

/** `placements` with each house's look of `rows` re-read in `content`, a catalog of its own whose looks
 *  `rows` do not index: the look the nation of the house's set builds its type as there, or the house
 *  record's tribe for a set every nation shares. */
function lookedInCatalog(
  content: ContentSet,
  rows: AuthoredWorldRows,
  placements: readonly AuthoredPlacement[],
): AuthoredPlacement[] {
  const nationOfSet = new Map((rows.buildingSets ?? []).map((set) => [set.id, set.nation]));
  return placements.map((p) => {
    if (p.kind !== 'building') return p;
    const set = rows.buildingLooks?.[p.look]?.set;
    const builder = (set === undefined ? undefined : nationOfSet.get(set)) ?? p.tribe;
    return { ...p, look: systems.placingHouse(content, p.typeId, builder).look };
  });
}
