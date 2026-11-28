import {
  type DecodedTerrain,
  type GroundTable,
  groundLatticeOf,
  groundTable,
  type MapContentNames,
} from '@open-northland/data/map-format';
import {
  type GameStageFindings,
  gameStageFindings,
  groundFindings,
  type HouseWaterOf,
  type MapGround,
  mapGround,
} from '@open-northland/editor/check';
import { decodedTerrainOf, type EditorTerrain, type MapContent } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import { changed } from '../../save/changes.js';
import { HEADQUARTERS_KEY_JOIN } from './headquarters.js';
import type { CheckRequest, CheckResponse } from './protocol.js';

/** What the worker's global scope and a test's stand-in share. */
export interface CheckPort {
  postMessage(message: CheckResponse): void;
  onmessage: ((event: { readonly data: CheckRequest }) => void) | null;
}

interface Session {
  map: MapContent;
  readonly names: MapContentNames;
  readonly ground: GroundTable;
  readonly isHeadquarters: HeadquartersTest;
  readonly houseWater: HouseWaterOf;
  /** Each terrain in the format's form and its ground, until a change puts another terrain in its
   *  scope. */
  readonly decoded: WeakMap<EditorTerrain, DecodedTerrain>;
  readonly grounds: WeakMap<EditorTerrain, MapGround>;
}

/**
 * Serves the checks of one open map off the page's thread: it keeps a copy of the map's lanes and
 * documents, which each request brings up to date with what changed, and reads it through the game's
 * stages and the checks of the ground. A terrain is turned into the format's form and into its ground
 * lattice again only once a change replaced it.
 */
export function serveChecks(port: CheckPort): void {
  let session: Session | null = null;
  port.onmessage = ({ data }) => {
    if (data.kind === 'open') {
      const { names, ground, headquarters, houses } = data.content;
      const keys = new Set(headquarters);
      const waterOf = new Map(houses);
      session = {
        map: data.map,
        names,
        ground: groundTable(ground),
        isHeadquarters: (house, level) => keys.has(`${house}${HEADQUARTERS_KEY_JOIN}${level}`),
        houseWater: (house, level) => waterOf.get(`${house}${HEADQUARTERS_KEY_JOIN}${level}`) ?? null,
        decoded: new WeakMap(),
        grounds: new WeakMap(),
      };
      return;
    }
    try {
      if (session === null) throw new Error('a check was asked for before its map');
      for (const change of data.changes) session.map = changed(session.map, change);
      const { findings, omitted } = findingsOf(session);
      port.postMessage({ kind: 'checked', id: data.id, findings, omitted });
    } catch (error) {
      port.postMessage({ kind: 'failed', id: data.id, message: String(error) });
    }
  };
}

function findingsOf({
  map,
  names,
  ground,
  isHeadquarters,
  houseWater,
  decoded,
  grounds,
}: Session): GameStageFindings {
  const stages = gameStageFindings(map, names, ({ terrain }) => held(decoded, terrain, decodedTerrainOf));
  const heldGround = held(grounds, map.main.terrain, ({ width, height, names: { patterns }, lanes }) =>
    mapGround(
      groundLatticeOf(width, height, { patterns, a: lanes.groundA, b: lanes.groundB }, ground),
      width,
      height,
    ),
  );
  return {
    findings: [...stages.findings, ...groundFindings(map, heldGround, { isHeadquarters, houseWater })],
    omitted: stages.omitted,
  };
}

/** What `make` makes of `terrain`, made once a terrain. */
function held<Made>(
  cache: WeakMap<EditorTerrain, Made>,
  terrain: EditorTerrain,
  make: (terrain: EditorTerrain) => Made,
): Made {
  let made = cache.get(terrain);
  if (made === undefined) {
    made = make(terrain);
    cache.set(terrain, made);
  }
  return made;
}
