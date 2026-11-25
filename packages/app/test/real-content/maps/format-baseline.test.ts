import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { jsonFingerprint, MapsIndex, mapLobbySlots } from '@open-northland/data';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { loadMapScript, loadTerrainMap } from '../../../src/content/map/loader.js';
import type { ContentFetch } from '../../../src/content/url.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import {
  type AuthoredJoinRows,
  mapScriptWorld,
  resolveAuthoredPlacements,
  terrainSceneFor,
} from '../../../src/game/world/index.js';
import { checkoutRoot } from '../../support/checkout-root.js';
import { contentDir, hasRealIr, loadContentUnderTest, rawIrUnderTest } from '../helpers.js';

/**
 * The format baseline: per map of the index, the SHA-256 of each input the world build takes (the
 * lobby rows, the resolved script with its mission program, the authored placements, the terrain
 * scene lanes) and of the built world's map fingerprint and state. `ON_FORMAT_BASELINE=write` writes
 * them to the ignored `bench-out/format-baseline/`; without it each map is compared against that dump,
 * and the suite skips while there is none. Only hashes leave the content directory.
 */

const BASELINE_DIR = resolve(checkoutRoot(), 'bench-out', 'format-baseline');
const WRITING = process.env.ON_FORMAT_BASELINE === 'write';

/** Any fixed seed: the world state is compared like with like, and the browser draws its own. */
const BASELINE_SEED = 7;
/** The sim's half-cell lattice is `2W x 2H` over the map's cells. */
const HALF_CELLS_PER_CELL = 2;
/** One map's load, script joins and world build; a hang guard sized for a contended machine. */
const MAP_TIMEOUT_MS = 120_000;

interface BaselineDump {
  /** The data pack the content was converted from; a dump over another pack proves nothing. */
  readonly archiveSha256: string | null;
  readonly seams: Readonly<Record<string, string>>;
}

/** A `fetch` over the content directory, so the maps load through the game's own loaders. */
const diskFetch: ContentFetch = (path) => {
  const file = resolve(contentDir(), `.${path}`);
  return Promise.resolve(
    existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 }),
  );
};

function indexedMapIds(): string[] {
  const index = MapsIndex.parse(JSON.parse(readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8')));
  return index.map((entry) => entry.id).sort();
}

function contentArchive(): string | null {
  const stamp = resolve(contentDir(), 'build-stamp.json');
  if (!existsSync(stamp)) return null;
  const parsed: unknown = JSON.parse(readFileSync(stamp, 'utf8'));
  const archive =
    typeof parsed === 'object' && parsed !== null && 'archiveSha256' in parsed && parsed.archiveSha256;
  return typeof archive === 'string' ? archive : null;
}

/** Every seam of one map, keyed by a name a failure reports: a mission by its index, a placement list
 *  by its kind, a scene lane and a script field by their names. */
async function seamHashes(mapId: string): Promise<Record<string, string>> {
  const [map, script] = await Promise.all([
    loadTerrainMap(mapId, diskFetch),
    loadMapScript(mapId, diskFetch),
  ]);
  if (map === null) throw new Error(`${mapId}: the terrain loader refused the map`);
  const ir = rawIrUnderTest() as ContentIr & AuthoredJoinRows;
  const { merge } = await loadContentUnderTest();
  const seams: Record<string, string> = {};
  const put = (seam: string, value: unknown): void => {
    seams[seam] = jsonFingerprint(value);
  };

  const lobby = script === null ? [] : mapLobbySlots(script);
  put('lobby', lobby);
  // `missions` is `resolveMissionScript`'s program, which the world runs.
  const { missions, ...setup } = mapScriptWorld(script, ir);
  for (const [index, mission] of (missions?.missions ?? []).entries()) put(`missions[${index}]`, mission);
  for (const [field, value] of Object.entries(setup)) put(`script.${field}`, value);

  if (map.entities !== undefined) {
    const nodes = { width: map.width * HALF_CELLS_PER_CELL, height: map.height * HALF_CELLS_PER_CELL };
    const { placements, familyLinks } = resolveAuthoredPlacements(map.entities, ir, nodes, setup);
    for (const kind of new Set(placements.map((placement) => placement.kind)))
      put(
        `placements.${kind}`,
        placements.filter((placement) => placement.kind === kind),
      );
    put('placements.familyLinks', familyLinks);
  }

  for (const [lane, value] of Object.entries(terrainSceneFor(map))) put(`scene.${lane}`, value);

  const params = new URLSearchParams({ map: mapId, seed: String(BASELINE_SEED) });
  const { sim } = buildMapWorldFromInputs({
    map,
    ir,
    script,
    content: merge.content,
    session: mapSession(params, lobby),
    missions: null,
    save: null,
  });
  put('mapFingerprint', sim.mapFingerprint ?? null);
  put('worldState', sim.hashState());
  return seams;
}

function seamDifferences(
  baseline: Readonly<Record<string, string>>,
  current: Record<string, string>,
): string[] {
  const seams = [...new Set([...Object.keys(baseline), ...Object.keys(current)])].sort();
  return seams.flatMap((seam) => {
    const before = baseline[seam];
    const now = current[seam];
    if (before === now) return [];
    if (before === undefined) return [`${seam}: new`];
    return [now === undefined ? `${seam}: gone` : `${seam}: changed`];
  });
}

function dumpPath(mapId: string): string {
  return resolve(BASELINE_DIR, `${mapId}.json`);
}

function isBaselineDump(value: unknown): value is BaselineDump {
  if (typeof value !== 'object' || value === null || !('seams' in value) || !('archiveSha256' in value))
    return false;
  const { seams, archiveSha256 } = value;
  return (
    (archiveSha256 === null || typeof archiveSha256 === 'string') &&
    typeof seams === 'object' &&
    seams !== null &&
    Object.values(seams).every((hash) => typeof hash === 'string')
  );
}

function readDump(mapId: string): BaselineDump | null {
  const path = dumpPath(mapId);
  if (!existsSync(path)) return null;
  const dump: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isBaselineDump(dump)) throw new Error(`${path} is no format baseline; write the baseline again`);
  return dump;
}

const mapIds = hasRealIr() ? indexedMapIds() : [];

describe.runIf(hasRealIr() && (WRITING || existsSync(BASELINE_DIR)))('format baseline', () => {
  beforeAll(() => {
    if (!WRITING) return;
    rmSync(BASELINE_DIR, { recursive: true, force: true });
    mkdirSync(BASELINE_DIR, { recursive: true });
  });

  it.skipIf(WRITING)('holds a baseline for every map of the index and none other', () => {
    const dumped = readdirSync(BASELINE_DIR)
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
      .sort();
    expect(dumped, 'maps of the baseline against the index').toEqual(mapIds);
  });

  for (const mapId of mapIds) {
    it(
      WRITING ? `records ${mapId}` : `${mapId} builds the same world inputs as the baseline`,
      async () => {
        const seams = await seamHashes(mapId);
        const archiveSha256 = contentArchive();
        if (WRITING) {
          const dump: BaselineDump = { archiveSha256, seams };
          writeFileSync(dumpPath(mapId), `${JSON.stringify(dump, null, 2)}\n`);
          return;
        }
        const baseline = readDump(mapId);
        if (baseline === null)
          throw new Error(`${mapId} has no baseline; it joined the index after the dump`);
        if (archiveSha256 !== null && baseline.archiveSha256 !== null)
          expect(archiveSha256, 'the baseline was taken over another data pack').toBe(baseline.archiveSha256);
        expect(seamDifferences(baseline.seams, seams), `${mapId} differs from the baseline`).toEqual([]);
      },
      MAP_TIMEOUT_MS,
    );
  }
});
