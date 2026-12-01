import type { Language } from '../../../src/languages.js';
import { groundTable } from '../../../src/map-format/derive/ground.js';
import type { MapScope } from '../../../src/map-format/files.js';
import type { LoweringRows } from '../../../src/map-format/lower/names.js';
import { briefingVoices, lowerBriefingPage } from '../../../src/map-format/lower/page.js';
import { ScriptNotLowered } from '../../../src/map-format/lower/refusal.js';
import { lowerScript } from '../../../src/map-format/lower/script.js';
import { lowerTerrain } from '../../../src/map-format/lower/terrain.js';
import type { MetaDocument } from '../../../src/map-format/meta.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import { COMMITTED_MAP_NAMES, corpusMaps } from '../committed-map.js';
import { formatJson } from './json.js';

/** The content rows the corpus lowers against: the names of {@link COMMITTED_MAP_NAMES} under invented
 *  type ids, so a change in what a stored map means shows apart from the pack. */
const ROWS: LoweringRows = {
  tribes: ['fjordfolk', 'marshfolk', 'elk', 'hare'].map((id, index) => ({ typeId: index + 1, id })),
  jobs: ['porter', 'warden', 'grown'].map((id, index) => ({ typeId: index + 1, id })),
  goods: COMMITTED_MAP_NAMES.goods.map((id, index) => ({ typeId: index + 1, id })),
  buildings: COMMITTED_MAP_NAMES.buildings.map((id, index) => ({ typeId: index + 1, id })),
  jobExperience: COMMITTED_MAP_NAMES.experienceTracks.map((id, index) => ({ typeId: index + 1, id })),
};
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
  return { script, terrain: lowerTerrain(scope.terrain, GROUNDS), pages };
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
