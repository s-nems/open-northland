import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type AuthoredJoinRows,
  jsonFingerprint,
  MAP_AI_DEFAULT_UNIT_LIMIT,
  type MapScript,
  MapsIndex,
  mapLobbySlots,
  TRANSITION_NONE,
} from '@open-northland/data';
import { NO_OVERLAY, type SubMapId } from '@open-northland/data/map-format';
import { exportSaveGame, mapFingerprint, SAVE_MAP_KEY, type Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  loadMapMeta,
  loadMapScript,
  loadTerrainMap,
  lowerMapTerrain,
} from '../../../src/content/map/loader.js';
import { buildScriptLandscapeTerrain } from '../../../src/content/map/script-landscape.js';
import type { ContentFetch } from '../../../src/content/url.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { sessionMapScript } from '../../../src/game/match/seat-tribes.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import { resolveAuthoredPlacements, terrainSceneFor } from '../../../src/game/world/index.js';
import { checkoutRoot } from '../../support/checkout-root.js';
import { contentDir, hasRealIr, irPath, loadContentUnderTest, rawIrUnderTest } from '../helpers.js';

/**
 * The format baseline: per map of the index and per sub-map of each, the SHA-256 of what the world
 * build takes and builds, keyed finely enough that a difference the format switch is allowed names its
 * own key. With
 * `ON_FORMAT_BASELINE=write` it records them in the ignored `bench-out/format-baseline/`, with the
 * data they were made over; `compare` checks the current code against that record. Without the
 * variable the file skips. Only hashes leave the content directory.
 */

const MODE = process.env.ON_FORMAT_BASELINE;
const BASELINE_DIR = resolve(checkoutRoot(), 'bench-out', 'format-baseline');
/** Dotted, so no map id (a dotless slug) can name it. */
const STAMP_FILE = 'baseline.stamp.json';

/** Any fixed seed: the world state is compared like with like, and the browser draws its own. */
const BASELINE_SEED = 7;
/** The label every continent takes in the fingerprint the labels are kept out of. */
const UNLABELLED_CONTINENT = 0;
/** Seams the format drops: the per-cell `typeIds` lane, which no reader of the format has. */
const DROPPED_SEAMS: ReadonlySet<string> = new Set(['scene.typeIds']);
/** How far a terrain document's transition value sits above the stored `emt` value. */
const OVERLAY_OFFSET = 1;
/** Every map's load, joins and world build; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 3_600_000;

/** What a baseline was made over. The data pack must match for a comparison to mean anything; the IR
 *  version and translations may move with a converter change and are kept for the message. */
interface BaselineStamp {
  readonly archiveSha256: string;
  /** `build-stamp.json` for a built `content/`; a fresh pipeline output has none, so the pinned pack. */
  readonly archiveFrom: 'content stamp' | 'pinned pack';
  readonly irVersion: number | null;
  readonly translations: string | null;
  readonly commit: string;
}

type Seams = Record<string, string>;

/** A `fetch` over the content directory, so the maps load through the game's own loaders. */
const diskFetch: ContentFetch = (path) => {
  const file = resolve(contentDir(), `.${path}`);
  return Promise.resolve(
    existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 }),
  );
};

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function currentStamp(): BaselineStamp {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: checkoutRoot(), encoding: 'utf8' }).trim();
  const irVersion = field(field(readJson(irPath()), 'manifest'), 'version');
  const buildStamp = resolve(contentDir(), 'build-stamp.json');
  const built = existsSync(buildStamp) ? readJson(buildStamp) : null;
  const builtArchive = stringOrNull(field(built, 'archiveSha256'));
  const pinned = stringOrNull(
    field(readJson(resolve(checkoutRoot(), 'scripts', 'data-release.json')), 'sha256'),
  );
  const archiveSha256 = builtArchive ?? pinned;
  if (archiveSha256 === null) throw new Error('neither a content stamp nor the pack pin names a data pack');
  return {
    archiveSha256,
    archiveFrom: builtArchive === null ? 'pinned pack' : 'content stamp',
    irVersion: typeof irVersion === 'number' ? irVersion : null,
    translations: stringOrNull(field(built, 'translations')),
    commit,
  };
}

function describeStamp(stamp: BaselineStamp): string {
  return `pack ${stamp.archiveSha256} (${stamp.archiveFrom}), IR ${stamp.irVersion}, translations ${stamp.translations}, commit ${stamp.commit}`;
}

function readStamp(): BaselineStamp {
  const path = resolve(BASELINE_DIR, STAMP_FILE);
  if (!existsSync(path)) throw new Error(`no format baseline at ${BASELINE_DIR}; write it first`);
  const stamp = readJson(path);
  const archiveSha256 = field(stamp, 'archiveSha256');
  const archiveFrom = field(stamp, 'archiveFrom');
  const irVersion = field(stamp, 'irVersion');
  const commit = field(stamp, 'commit');
  if (
    typeof archiveSha256 !== 'string' ||
    (archiveFrom !== 'content stamp' && archiveFrom !== 'pinned pack') ||
    typeof commit !== 'string'
  )
    throw new Error(`${path} is no format baseline stamp; write the baseline again`);
  return {
    archiveSha256,
    archiveFrom,
    irVersion: typeof irVersion === 'number' ? irVersion : null,
    translations: stringOrNull(field(stamp, 'translations')),
    commit,
  };
}

/** One world the baseline records: a map of the index, or a sub-map of one. */
interface World {
  readonly mapId: string;
  readonly subMap: SubMapId | null;
}

/** What a sub-map's key holds between its map id and its own, as its files name it. */
const SUB_MAP_KEY_INFIX = '.sub-';

/** The name a world's seams are filed under: its map id, a sub-map's followed by its own id. */
function worldKey({ mapId, subMap }: World): string {
  return subMap === null ? mapId : `${mapId}${SUB_MAP_KEY_INFIX}${subMap}`;
}

async function indexedWorlds(): Promise<World[]> {
  const index = MapsIndex.parse(readJson(resolve(contentDir(), 'maps-index.json')));
  const worlds: World[] = [];
  for (const { id } of index) {
    worlds.push({ mapId: id, subMap: null });
    for (const { id: subMap } of (await loadMapMeta(id, diskFetch))?.subMaps ?? [])
      worlds.push({ mapId: id, subMap });
  }
  return worlds.sort((a, b) => (worldKey(a) < worldKey(b) ? -1 : 1));
}

function dumpedWorldKeys(): string[] {
  return readdirSync(BASELINE_DIR)
    .filter((file) => /^[^.]+(\.sub-s\d+)?\.json$/.test(file))
    .map((file) => file.slice(0, -'.json'.length))
    .sort();
}

function dumpPath(key: string): string {
  return resolve(BASELINE_DIR, `${key}.json`);
}

function readSeams(key: string): Seams {
  const seams = readJson(dumpPath(key));
  if (
    typeof seams !== 'object' ||
    seams === null ||
    !Object.values(seams).every((hash) => typeof hash === 'string')
  )
    throw new Error(`${dumpPath(key)} holds no seam hashes; write the baseline again`);
  return seams as Seams;
}

type Row = Readonly<Record<string, unknown>>;

/** `rows` sorted by `keys`, rows that compare equal in their order. */
function ordered<R>(rows: readonly R[], ...keys: readonly ((row: R) => number | string)[]): R[] {
  return [...rows].sort((a, b) => {
    for (const key of keys) {
      const [x, y] = [key(a), key(b)];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  });
}

/** The first row of each `key`, or the last, in the order the keys first appear. */
function onePer<R>(rows: readonly R[], key: (row: R) => string | number, keep: 'first' | 'last'): R[] {
  const kept = new Map<string | number, R>();
  for (const row of rows) if (keep === 'last' || !kept.has(key(row))) kept.set(key(row), row);
  return [...kept.values()];
}

/** How many slots a combined condition reads, where it reads fewer than its line holds. */
const SLOTS_READ: Readonly<Record<number, number>> = { 3: 1, 4: 2 };

/**
 * The script's rows the format stores as sets, or on the things they belong to, in the format's
 * order, for the seams that hash them; the world is built from the script as it is. Each step is a
 * lossy case of FORMAT.md "Import of original maps":
 * - `diplomacy`: of two rows for a pair the later counts; pairs ascend.
 * - `relationFlags`: a row flags its pair both ways, so each pair stands once, lower seat first.
 * - `humanNames`: the first row of a number counts; `humanPalettes` and `tradeAgreements` stand by
 *   the number of their group, the rows of one number in their order.
 */
function inFormatOrder(script: MapScript): MapScript {
  const kinds = ['notChangeable', 'hide', 'hideDetails'];
  const flags = script.relationFlags.map(({ kind, a, b }) => ({
    kind,
    a: Math.min(a, b),
    b: Math.max(a, b),
  }));
  return {
    ...script,
    diplomacy: ordered(
      onePer(script.diplomacy, (row) => `${row.from}:${row.to}`, 'last'),
      (row) => row.from,
      (row) => row.to,
    ),
    relationFlags: ordered(
      onePer(flags, (row) => `${row.kind}:${row.a}:${row.b}`, 'first'),
      (row) => kinds.indexOf(row.kind),
      (row) => row.a,
      (row) => row.b,
    ),
    humanNames: ordered(
      onePer(script.humanNames, (row) => row.humanId, 'first'),
      (row) => row.humanId,
    ),
    humanPalettes: ordered(script.humanPalettes, (row) => row.humanId),
    tradeAgreements: ordered(script.tradeAgreements, (row) => row.missionId),
  };
}

type AiSeat = MapScript['ai'][number];

/**
 * The computer rows in the format's order: seats ascend; an absent cap is 0 and a limit of the
 * default is absent; the first condition of a slot counts, and after them every further `onExternal`
 * line, whose raised flag the game reads; a `not` reads one slot and an `either` two; the
 * switched-off modules are a set.
 */
function aiInFormatOrder(seats: readonly AiSeat[]): AiSeat[] {
  return ordered(seats, (seat) => seat.player).map(({ unitLimit, ...seat }) => {
    const first = new Set(onePer(seat.conditions, (condition) => condition.slot, 'first'));
    const further = seat.conditions.filter(
      (condition) => !first.has(condition) && condition.kind === 'onExternal',
    );
    return {
      ...seat,
      ...(unitLimit === undefined || unitLimit === MAP_AI_DEFAULT_UNIT_LIMIT ? {} : { unitLimit }),
      maxUnitLimit: seat.maxUnitLimit ?? 0,
      disabledComputerModules: ordered(seat.disabledComputerModules, (module) => module),
      conditions: [...first, ...further].map((condition) =>
        condition.kind !== 'onConditions'
          ? condition
          : {
              ...condition,
              slots: condition.slots.slice(0, SLOTS_READ[condition.mode] ?? condition.slots.length),
            },
      ),
    };
  });
}

/** The key the `TradeAgreements` component holds its rows under. */
const TRADE_ROWS_KEY = 'agreements';
/** The key of the number the command queue gives its next command. */
const COMMAND_COUNT_KEY = 'nextSequence';

/**
 * The built world's whole state as a save holds it, with two orders and one count taken out. The
 * count is the number the next command takes: a row a script writes twice, such as a `diplomacy` row
 * of one stance, costs a setup command each time and is stored once. A saved map's entries
 * stand by their key, as the state hash reads a map, since a save keeps the order they were set in.
 * The trade agreements stand by the number of their house, the rows of one house in their order:
 * the format holds a trade on its group, so agreements of different houses lower in the groups'
 * order. A house reads only its own, and the sim keeps the first 60 of a map, which no corpus map
 * passes.
 */
function worldState(sim: Simulation, mapId: string): unknown {
  const { header: _header, ...state } = exportSaveGame(sim, { mapId });
  return JSON.parse(JSON.stringify(state), (key, value) => {
    if (key === SAVE_MAP_KEY && Array.isArray(value))
      return ordered(value as [unknown, unknown][], ([entry]) => JSON.stringify(entry));
    if (key === COMMAND_COUNT_KEY) return undefined;
    if (key === TRADE_ROWS_KEY && Array.isArray(value))
      return ordered(value as { missionId: number }[], (row) => row.missionId);
    return value;
  });
}

/** A resolved line as the format stores it: an `ExploreArea` with a zero in its point or range
 *  reveals the whole map, which the format writes as three zeros. */
function storedLine(line: Row): Row {
  if (line.opcode !== 'ExploreArea') return line;
  const { point, range } = line as {
    readonly point: { readonly hx: number; readonly hy: number };
    readonly range: number;
  };
  return point.hx === 0 || point.hy === 0 || range === 0
    ? { ...line, point: { hx: 0, hy: 0 }, range: 0 }
    : line;
}

/** The program, AI rows and modules the built simulation runs, a rule's goal and result lines apart. */
function scriptSeams(sim: Simulation, put: (seam: string, value: unknown) => void): void {
  for (const [index, { goals, results, ...rule }] of (sim.missions?.missions ?? []).entries()) {
    put(`missions[${index}]`, rule);
    for (const [line, goal] of goals.entries()) put(`missions[${index}].goals[${line}]`, goal);
    for (const [line, result] of results.entries())
      put(`missions[${index}].results[${line}]`, storedLine(result));
  }
  for (const [index, seat] of aiInFormatOrder(sim.mapAiScript ?? []).entries()) put(`ai[${index}]`, seat);
  put('modules', sim.mapModules ?? null);
}

/** Every seam of one map or sub-map, keyed by a name a failure reports. */
async function seamHashes(world: World): Promise<Seams> {
  const { mapId, subMap } = world;
  const ir = rawIrUnderTest() as ContentIr & AuthoredJoinRows;
  const [document, lowered] = await Promise.all([
    loadTerrainMap(mapId, diskFetch, subMap),
    loadMapScript(mapId, ir, diskFetch, subMap),
  ]);
  if (document === null) throw new Error(`${worldKey(world)}: the terrain loader refused the map`);
  const script = lowered?.script ?? null;
  const map = lowerMapTerrain(document, ir);
  const { merge } = await loadContentUnderTest();
  const seams: Seams = {};
  const put = (seam: string, value: unknown): void => {
    seams[seam] = jsonFingerprint(value);
  };

  const lobby = script === null ? [] : mapLobbySlots(script);
  put('lobby', lobby);
  const session = mapSession(new URLSearchParams({ map: mapId, seed: String(BASELINE_SEED) }), lobby);
  const { sim } = buildMapWorldFromInputs({
    map,
    ir,
    script,
    entities: lowered?.entities ?? null,
    content: merge.content,
    session,
    missions: null,
    save: null,
  });
  if (sim.terrain === undefined) throw new Error(`${worldKey(world)}: the world was built without its map`);
  scriptSeams(sim, put);
  // The rest of the script the world build was handed: diplomacy, relation rows, permissions, names.
  const {
    missions: _missions,
    ai: _ai,
    modules: _modules,
    ...setup
  } = sessionMapScript(session, script, ir).world;
  const inOrder = sessionMapScript(session, script === null ? null : inFormatOrder(script), ir).world;
  for (const key of Object.keys(setup)) put(`script.${key}`, inOrder[key as keyof typeof setup]);

  if (lowered !== null) {
    const { placements, familyLinks } = resolveAuthoredPlacements(lowered.entities, ir, sim.terrain, setup);
    for (const kind of new Set(placements.map((placement) => placement.kind)))
      put(
        `placements.${kind}`,
        placements.filter((placement) => placement.kind === kind),
      );
    put('placements.familyLinks', familyLinks);
  }

  const { transitions, ...scene } = terrainSceneFor(map);
  for (const [lane, value] of Object.entries(scene)) put(`scene.${lane}`, value);
  if (transitions !== undefined) put('scene.transitions', storedTransitions(transitions));

  // The terrain the world build hands the sim, held to the built world's own fingerprint, so the
  // continent labels can be keyed apart from the rest of it.
  const terrain = buildScriptLandscapeTerrain(map, ir);
  if (mapFingerprint(terrain) !== sim.mapFingerprint)
    throw new Error(
      `${worldKey(world)}: the rebuilt terrain no longer gives the built world's map fingerprint`,
    );
  put(
    'mapFingerprint',
    mapFingerprint({
      ...terrain,
      waterContinents: undefined,
      fishSwarms: terrain.fishSwarms?.map((swarm) => ({ ...swarm, continent: UNLABELLED_CONTINENT })),
    }),
  );
  put('continentLabels', {
    water: terrain.waterContinents,
    fish: terrain.fishSwarms?.map((swarm) => swarm.continent),
  });
  put('worldState', worldState(sim, mapId));
  return seams;
}

/** The overlays as the served terrain stored them before the format: a document value `v` above
 *  {@link NO_OVERLAY} stored as `v - 1`, no overlay as `TRANSITION_NONE`, the records as `types`. */
function storedTransitions(transitions: NonNullable<ReturnType<typeof terrainSceneFor>['transitions']>) {
  const stored = (lane: readonly number[]) =>
    lane.map((value) => (value === NO_OVERLAY ? TRANSITION_NONE : value - OVERLAY_OFFSET));
  const { types, a1, b1, a2, b2 } = transitions;
  return { types, a1: stored(a1), b1: stored(b1), a2: stored(a2), b2: stored(b2) };
}

function seamDifferences(mapId: string, baseline: Seams, current: Seams): string[] {
  const seams = [...new Set([...Object.keys(baseline), ...Object.keys(current)])]
    .filter((seam) => !DROPPED_SEAMS.has(seam))
    .sort();
  return seams.flatMap((seam) => {
    const before = baseline[seam];
    const now = current[seam];
    if (before === now) return [];
    if (before === undefined) return [`${mapId} ${seam}: new`];
    return [`${mapId} ${seam}: ${now === undefined ? 'gone' : 'changed'}`];
  });
}

async function writeBaseline(worlds: readonly World[]): Promise<void> {
  mkdirSync(BASELINE_DIR, { recursive: true });
  for (const world of worlds)
    writeFileSync(dumpPath(worldKey(world)), `${JSON.stringify(await seamHashes(world), null, 2)}\n`);
  const indexed = new Set(worlds.map(worldKey));
  for (const stale of dumpedWorldKeys().filter((key) => !indexed.has(key))) rmSync(dumpPath(stale));
  writeFileSync(resolve(BASELINE_DIR, STAMP_FILE), `${JSON.stringify(currentStamp(), null, 2)}\n`);
}

async function compareBaseline(worlds: readonly World[]): Promise<void> {
  const baseline = readStamp();
  const current = currentStamp();
  expect(
    current.archiveSha256,
    `the baseline was made over ${describeStamp(baseline)}; the content under test is ${describeStamp(current)}`,
  ).toBe(baseline.archiveSha256);
  expect(dumpedWorldKeys(), 'maps and sub-maps of the baseline against the index').toEqual(
    worlds.map(worldKey),
  );
  const differences: string[] = [];
  for (const world of worlds) {
    const key = worldKey(world);
    differences.push(...seamDifferences(key, readSeams(key), await seamHashes(world)));
  }
  expect(differences, `differences from the baseline made over ${describeStamp(baseline)}`).toEqual([]);
}

describe.runIf(MODE !== undefined && MODE !== '')('format baseline', () => {
  const title =
    MODE === 'write' ? 'records what every map builds' : 'every map builds what the baseline recorded';
  it(title, { timeout: CORPUS_TIMEOUT_MS }, async () => {
    if (MODE !== 'write' && MODE !== 'compare')
      throw new Error(`ON_FORMAT_BASELINE is "${MODE}"; it takes write or compare`);
    if (!hasRealIr()) throw new Error(`no generated content at ${contentDir()}`);
    const worlds = await indexedWorlds();
    if (MODE === 'write') await writeBaseline(worlds);
    else await compareBaseline(worlds);
  });
});
