import type { SubMapId } from '@open-northland/data';
import {
  type GameStageFindings,
  gameStageFindings,
  groundFindings,
  type HouseWaterOf,
  type MapGround,
  mapGround,
} from '@open-northland/editor/check';
import {
  changed,
  decodedTerrainOf,
  type MapContent,
  type MapScopeModel,
  type PostedChange,
  redecodedTerrainOf,
  type TerrainDictionary,
  type TerrainLane,
} from '@open-northland/editor/model';
import { houseKey } from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  type DecodedTerrain,
  type GroundTable,
  groundLatticeOf,
  groundTable,
  type MapContentNames,
  relaidGroundLattice,
  type TerrainCellBox,
} from '@open-northland/map-format';
import type { CheckRequest, CheckResponse } from './protocol.js';

/** What the worker's global scope and a test's stand-in share. */
export interface CheckPort {
  postMessage(message: CheckResponse): void;
  onmessage: ((event: { readonly data: CheckRequest }) => void) | null;
}

/** A scope's terrain in the format's form, and what the terrain changed in since it was read. */
interface Decoded {
  readonly decoded: DecodedTerrain;
  readonly lanes: Set<TerrainLane>;
  readonly names: Set<TerrainDictionary>;
}

interface Session {
  map: MapContent;
  readonly names: MapContentNames;
  readonly ground: GroundTable;
  readonly isHeadquarters: HeadquartersTest;
  readonly houseWater: HouseWaterOf;
  /** Each scope's terrain in the format's form, until a change puts a terrain of another size or
   *  another sub-map in the scope, or the sub-map leaves the map. */
  readonly decoded: Map<SubMapId | null, Decoded>;
  /** The main map's ground with the cells its ground lanes changed in since, laid again where they
   *  changed, and the first index of its patterns that may name another pattern since; null until
   *  read, and after a change of its size or a ground lane whole. */
  mainGround: {
    readonly ground: MapGround;
    changed: TerrainCellBox | null;
    renamedFrom: number | null;
  } | null;
}

/** The lanes and the dictionary the ground of the checks is read from. */
const GROUND_LANES: ReadonlySet<TerrainLane> = new Set<TerrainLane>(['groundA', 'groundB']);
const GROUND_NAMES: TerrainDictionary = 'patterns';

/**
 * Serves the checks of one open map off the page's thread: it keeps a copy of the map's lanes and
 * documents, which each request brings up to date with what changed, and reads it through the game's
 * stages and the checks of the ground. A terrain's form gathers again only the sets of the lanes that
 * changed, and the ground is read again only once its own lanes changed.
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
        isHeadquarters: (house) => keys.has(houseKey(house)),
        houseWater: (house) => waterOf.get(houseKey(house)) ?? null,
        decoded: new Map(),
        mainGround: null,
      };
      return;
    }
    try {
      if (session === null) throw new Error('a check was asked for before its map');
      for (const change of data.changes) {
        noteChange(session, change);
        session.map = changed(session.map, change);
      }
      for (const subMap of session.decoded.keys())
        if (subMap !== null && !session.map.subMaps.has(subMap)) session.decoded.delete(subMap);
      const { findings, omitted } = findingsOf(session);
      port.postMessage({ kind: 'checked', id: data.id, findings, omitted });
    } catch (error) {
      port.postMessage({ kind: 'failed', id: data.id, message: String(error) });
    }
  };
}

/** Lets `session`'s readings of a terrain know what `change`, about to be taken in, changes of it. */
function noteChange(session: Session, change: PostedChange): void {
  if (change.document === 'scope') {
    session.decoded.delete(change.subMap);
    return;
  }
  if (change.document !== 'terrain') return;
  const scope = change.subMap === null ? session.map.main : session.map.subMaps.get(change.subMap);
  const lanes = new Set<TerrainLane>([
    ...(Object.keys(change.lanes) as TerrainLane[]),
    ...change.patches.map((patch) => patch.lane),
  ]);
  const names = Object.keys(change.names) as TerrainDictionary[];
  const resized = scope?.terrain.width !== change.width || scope.terrain.height !== change.height;
  const held = session.decoded.get(change.subMap);
  if (resized) session.decoded.delete(change.subMap);
  else if (held !== undefined) {
    for (const lane of lanes) held.lanes.add(lane);
    for (const dictionary of names) held.names.add(dictionary);
  }
  if (change.subMap !== null || session.mainGround === null) return;
  const replaced = Object.keys(change.lanes).some((lane) => GROUND_LANES.has(lane as TerrainLane));
  if (resized || replaced) {
    session.mainGround = null;
    return;
  }
  // A dictionary gains or loses names at its end, so the names before stay those the ground read.
  const before = scope?.terrain.names[GROUND_NAMES];
  const after = change.names[GROUND_NAMES];
  if (before !== undefined && after !== undefined) {
    const shared = sharedNames(before, after);
    const held = session.mainGround.renamedFrom;
    session.mainGround.renamedFrom = held === null ? shared : Math.min(held, shared);
  }
  for (const patch of change.patches) {
    if (!GROUND_LANES.has(patch.lane)) continue;
    const box = { minCol: patch.minX, maxCol: patch.maxX, minRow: patch.minY, maxRow: patch.maxY };
    session.mainGround.changed = joinedCells(session.mainGround.changed, box);
  }
}

/** How many names `a` and `b` share from their start. */
function sharedNames(a: readonly string[], b: readonly string[]): number {
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at++;
  return at;
}

/** Whether a cell outside `box` names a pattern from index `from` on in either ground lane: its ground
 *  may differ from the one read before the patterns changed there. */
function renamedOutside(
  lanes: { readonly a: ArrayLike<number>; readonly b: ArrayLike<number> },
  width: number,
  from: number,
  box: TerrainCellBox | null,
): boolean {
  for (const lane of [lanes.a, lanes.b]) {
    for (let cell = 0; cell < lane.length; cell++) {
      if ((lane[cell] ?? 0) < from) continue;
      const col = cell % width;
      const row = (cell - col) / width;
      const inBox =
        box !== null && col >= box.minCol && col <= box.maxCol && row >= box.minRow && row <= box.maxRow;
      if (!inBox) return true;
    }
  }
  return false;
}

function joinedCells(a: TerrainCellBox | null, b: TerrainCellBox): TerrainCellBox {
  if (a === null) return b;
  return {
    minCol: Math.min(a.minCol, b.minCol),
    maxCol: Math.max(a.maxCol, b.maxCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxRow: Math.max(a.maxRow, b.maxRow),
  };
}

/** The main map's ground as it stands: read whole the first time, then laid again where it changed. */
function mainGroundOf(session: Session): MapGround {
  const { width, height, names, lanes } = session.map.main.terrain;
  const ground = { names: names.patterns, a: lanes.groundA, b: lanes.groundB };
  const held =
    session.mainGround !== null &&
    session.mainGround.renamedFrom !== null &&
    renamedOutside(ground, width, session.mainGround.renamedFrom, session.mainGround.changed)
      ? null
      : session.mainGround;
  let read: MapGround;
  if (held === null) read = mapGround(groundLatticeOf(width, height, ground, session.ground), width, height);
  else if (held.changed === null) read = held.ground;
  else {
    const relaid = relaidGroundLattice(
      held.ground.lattice,
      width,
      height,
      ground,
      session.ground,
      held.changed,
    );
    read = mapGround(relaid.lattice, width, height, relaid.kindsChanged ? undefined : held.ground);
  }
  session.mainGround = { ground: read, changed: null, renamedFrom: null };
  return read;
}

/** `scope`'s terrain in the format's form, gathering again only what changed since it was last read. */
function decodedOf(session: Session, scope: MapScopeModel): DecodedTerrain {
  const held = session.decoded.get(scope.subMap);
  const decoded =
    held === undefined
      ? decodedTerrainOf(scope.terrain)
      : held.lanes.size === 0 && held.names.size === 0
        ? held.decoded
        : redecodedTerrainOf(held.decoded, scope.terrain, held);
  session.decoded.set(scope.subMap, { decoded, lanes: new Set(), names: new Set() });
  return decoded;
}

function findingsOf(session: Session): GameStageFindings {
  const { map, names, isHeadquarters, houseWater } = session;
  const stages = gameStageFindings(map, names, (scope) => decodedOf(session, scope));
  return {
    findings: [
      ...stages.findings,
      ...groundFindings(map, mainGroundOf(session), { isHeadquarters, houseWater }),
    ],
    omitted: stages.omitted,
  };
}
