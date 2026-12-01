import { contentJoins } from '../../../src/content-joins.js';
import type { Language } from '../../../src/languages.js';
import { groundTable } from '../../../src/map-format/derive/ground.js';
import type { MapScope } from '../../../src/map-format/files.js';
import type { LoweringRows } from '../../../src/map-format/lower/names.js';
import { briefingVoices, lowerBriefingPage } from '../../../src/map-format/lower/page.js';
import { ScriptNotLowered } from '../../../src/map-format/lower/refusal.js';
import { type LoweredScript, lowerScript } from '../../../src/map-format/lower/script.js';
import { lowerTerrain } from '../../../src/map-format/lower/terrain.js';
import type { MetaDocument } from '../../../src/map-format/meta.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import type { TerrainEntities } from '../../../src/schema/maps/entities.js';
import type { TerrainMapFile } from '../../../src/schema/maps/terrain/file.js';
import { COMMITTED_MAP_NAMES, corpusMaps } from '../committed-map.js';
import { formatJson } from './json.js';

/** The type id each invented name of {@link COMMITTED_MAP_NAMES} takes, counted from 1 in its list. */
const typed = (names: readonly string[]) => names.map((id, index) => ({ typeId: index + 1, id }));
/** A species placed with a living record, as every animal of the corpus is. */
const ANIMAL_HITPOINTS = 100;

/** The content rows the corpus lowers against and joins its names through: every name space a map
 *  names, under invented type ids, so a change in what a stored map means shows apart from the pack. */
const ROWS: LoweringRows = {
  tribes: typed(COMMITTED_MAP_NAMES.tribes),
  jobs: typed(COMMITTED_MAP_NAMES.jobs),
  goods: typed(COMMITTED_MAP_NAMES.goods),
  buildings: typed(COMMITTED_MAP_NAMES.buildings),
  vehicles: typed(COMMITTED_MAP_NAMES.vehicles),
  jobExperience: typed(COMMITTED_MAP_NAMES.experienceTracks),
  buildingBobs: COMMITTED_MAP_NAMES.houses.flatMap(({ name, levels }, house) =>
    levels.map((level) => ({ editName: name, level, typeId: house + 1, tribeId: 1 })),
  ),
  landscapeGfx: COMMITTED_MAP_NAMES.landscape.map((editName, index) => ({ index, editName })),
  animals: COMMITTED_MAP_NAMES.species.map((species) => ({
    tribeType: COMMITTED_MAP_NAMES.tribes.indexOf(species) + 1,
    hitpointsAdult: ANIMAL_HITPOINTS,
  })),
};
const JOINS = contentJoins(ROWS);

/** The logic types of the corpus's ground: heath is land at resistance 2, shallows water at 1. */
const LAND = 2;
const WATER = 1;
const GROUNDS = groundTable({
  patterns: [
    { editName: 'heath 01', logicType: LAND },
    { editName: 'heath 02', logicType: LAND },
    { editName: 'shallows 01', logicType: WATER },
  ],
  triangleTypes: [
    { type: WATER, isWater: true, humanCanWalkOn: false, moveResistance: WATER },
    { type: LAND, isWater: false, humanCanWalkOn: true, moveResistance: LAND },
  ],
});
/** The readers each page is set for: one of the corpus's main languages and one it never writes. */
const READERS: readonly Language[] = ['pol', 'ger'];

/** A scope as the world build reads it: its script, or why it cannot be built, its terrain, and every
 *  page as each reader's book sets it. */
function loweredScope(scope: MapScope, meta: MetaDocument) {
  const subMaps = meta.subMaps.map((subMap) => subMap.id);
  let script: unknown;
  try {
    script = lowerScript(scope.script, ROWS, { texts: scope.texts.texts, subMaps });
  } catch (error) {
    if (!(error instanceof ScriptNotLowered)) throw error;
    script = { refused: error.reason, where: error.where };
  }
  const sources = {
    texts: scope.texts,
    assets: meta.assets,
    voices: briefingVoices(scope.briefing),
    groups: scope.script.groups,
  };
  const pages = Object.fromEntries(
    scope.briefing.pages.map((page) => [
      page.id,
      Object.fromEntries(READERS.map((reader) => [reader, lowerBriefingPage(page, sources, reader)])),
    ]),
  );
  const terrain = lowerTerrain(scope.terrain, GROUNDS);
  return { script, terrain, pages, joined: joinedNames(script, terrain) };
}

/** The type id each name the world build joins resolves to, null for none: placed buildings by name
 *  and level, vehicles, animals, people by tribe and job, and landscape objects. The names a rule line
 *  holds reach the game as names, as the lowered lines show them. */
function joinedNames(script: unknown, terrain: TerrainMapFile) {
  const resolved = <Row>(rows: readonly Row[], key: (row: Row) => string, typeId: (row: Row) => unknown) =>
    Object.fromEntries(rows.map((row) => [key(row), typeId(row) ?? null]));
  const entities: TerrainEntities | undefined =
    typeof script === 'object' && script !== null && 'entities' in script
      ? (script as LoweredScript).entities
      : undefined;
  return {
    objects: resolved(terrain.objects.types, (name) => name, JOINS.landscape),
    ...(entities === undefined
      ? {}
      : {
          buildings: resolved(
            entities.buildings,
            ({ name, level }) => `${name} ${level}`,
            ({ name, level }) => JOINS.buildingBob(name, level)?.typeId,
          ),
          vehicles: resolved(
            entities.vehicles,
            ({ type }) => type,
            ({ type }) => JOINS.vehicleType(type),
          ),
          animals: resolved(
            entities.animals,
            ({ species }) => species,
            ({ species }) => JOINS.species(species),
          ),
          people: resolved(
            entities.humans,
            ({ tribe, role }) => `${tribe} ${role}`,
            ({ tribe, role }) => [JOINS.tribe(tribe) ?? null, JOINS.job(role) ?? null],
          ),
        }),
  };
}

/** What each map of the corpus in `directory` means to the game: whether it plays, else each reason it
 *  is refused for, and each scope lowered, as {@link formatJson} writes it with sorted keys. */
export function loweredCorpus(directory: URL): string {
  const maps = corpusMaps(directory).map((stored) => {
    const read = validateMap(stored.files, COMMITTED_MAP_NAMES);
    const verdict = read.ok ? 'plays' : [...new Set(read.refusals.map((refusal) => refusal.reason))];
    const { map } = read;
    if (map === null) return [stored.mapId, { verdict }];
    const subMaps = Object.fromEntries(
      [...map.subMaps].map(([id, scope]) => [id, loweredScope(scope, map.meta)]),
    );
    return [stored.mapId, { verdict, main: loweredScope(map.main, map.meta), subMaps }];
  });
  return formatJson(Object.fromEntries(maps), true);
}
