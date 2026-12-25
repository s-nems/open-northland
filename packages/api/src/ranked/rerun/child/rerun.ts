import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { constants, gunzip } from 'node:zlib';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { mergeRealContent } from '@open-northland/content/real-content';
import {
  loadVerifiedMapDocuments,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
} from '@open-northland/content/transfer/documents';
import { type ContentSet, parseGeneratedContentSet, StaleContentError } from '@open-northland/data';
import type { GameSession } from '@open-northland/lockstep';
import { decodeTerrain } from '@open-northland/map-format';
import { MAX_RECORDING_BYTES, type Recording, type RecordingIdentity } from '@open-northland/net-protocol';
import { CLIENT_BUILD } from '@open-northland/platform/build-version';
import type { Simulation } from '@open-northland/sim';
import { readRecording } from '@open-northland/world/session/recording/read';
import { runRecording } from '@open-northland/world/session/recording/run';
import { buildRelayedMapWorld } from '@open-northland/world/session/worker/map-world-boot';
import { errorMessage } from '../../../log.js';
import type { PlayedAgain, RerunJob, RerunReport } from '../report.js';
import { contentTrees, forgetTree, HostError, keepOnly } from './content-trees.js';
import { CrossCheck } from './cross-check.js';

/** Ticks between two looks at the process's memory, under a minute of the game. */
const MEMORY_CHECK_TICKS = 512;
const BYTES_PER_MB = 1024 * 1024;
/** A reason comes from a stranger's file and goes to a table and a log. */
const MAX_REASON_LENGTH = 300;

/** The recording cannot be played here, however often it is tried. */
class Refusal extends Error {}
class OutOfMemory extends Error {}

/** The files a match was played on, by the fingerprints its players' games agreed on. */
interface GameFiles {
  readonly ir: ContentIr;
  readonly real: ContentSet;
  readonly map: VerifiedMapDocuments;
}

/** Plays the job's recording to its end in the game's own world. `build` is the client build whose code this
 *  is: the players' games and this process agree on a world only when they share it. */
export async function rerun(job: RerunJob, build = CLIENT_BUILD): Promise<RerunReport> {
  try {
    const recording = await recordingOf(job, build);
    return await played(recording, await gameFiles(job, recording.header.identity), job.memoryMb);
  } catch (error) {
    const note = reasonOf(error);
    if (error instanceof Refusal) return { kind: 'refused', note };
    if (error instanceof HostError) return { kind: 'later', note };
    if (error instanceof OutOfMemory) return { kind: 'unfinished', note };
    throw error;
  }
}

async function recordingOf({ recording: path, ...job }: RerunJob, build: string): Promise<Recording> {
  let recording: Recording;
  try {
    const text = await promisify(gunzip)(await readFile(path), {
      // One cut short with its relay is good up to where it ends.
      finishFlush: constants.Z_SYNC_FLUSH,
      maxOutputLength: MAX_RECORDING_BYTES,
    });
    recording = readRecording(text.toString('utf8'));
  } catch (error) {
    throw new Refusal(`the recording does not read: ${withoutQuotes(reasonOf(error))}`);
  }
  const { match, session, players, identity } = recording.header;
  const seated = (side: readonly { account: string | null; seat: number }[]): string =>
    side
      .map(({ account, seat }) => `${account} ${seat}`)
      .sort()
      .join();
  const isTheMatch =
    match === job.match &&
    seated(players) === seated(job.players) &&
    session.duel === true &&
    session.initialSave === undefined &&
    session.world.kind === 'map' &&
    session.world.mapId === job.map &&
    session.speed === job.speed;
  if (!isTheMatch) throw new Refusal('the recording is of another match than the one it was stored for');
  if (identity.client !== build) {
    throw new Refusal(
      `it was played on game version ${identity.version}, and only the server of that version can run it`,
    );
  }
  return recording;
}

/** The content and the map of the tree whose fingerprints are the match's. */
async function gameFiles({ contentUrl, cacheDir, map: mapId }: RerunJob, identity: RecordingIdentity) {
  const { trees, silence } = await contentTrees(contentUrl, cacheDir);
  for (const { hash, fetch } of trees) {
    let files: GameFiles | null;
    try {
      files = await matching(identity, mapId, fetch);
    } catch (error) {
      if (error instanceof HostError) throw error;
      // Half a file, or one the disk spoiled: it is downloaded again on the next try.
      if (hash !== null) await forgetTree(cacheDir, hash);
      throw new HostError(`the game's content does not read: ${reasonOf(error)}`);
    }
    if (files === null) continue;
    if (hash !== null) await keepOnly(cacheDir, [hash, trees[0]?.hash ?? null]);
    return files;
  }
  throw (
    silence ?? new Refusal('the web host no longer serves the content or the map the match was played on')
  );
}

async function matching(
  identity: RecordingIdentity,
  mapId: string,
  fetch: (path: string) => Promise<Response>,
): Promise<GameFiles | null> {
  const response = await fetch('/ir.json');
  if (!response.ok) return null;
  const ir = (await response.json()) as ContentIr;
  const real = generatedContent(ir);
  if (real === null) return null;
  if (contentLobbyFingerprint(real) !== identity.content) return null;
  const map = await loadVerifiedMapDocuments(mapId, fetch);
  return map === null || map.fingerprint !== identity.map ? null : { ir, real, map };
}

/** The generated content set; null for one of another release's shape. */
function generatedContent(raw: unknown): ContentSet | null {
  try {
    return parseGeneratedContentSet(raw);
  } catch (error) {
    if (error instanceof StaleContentError) return null;
    throw error;
  }
}

async function played(recording: Recording, files: GameFiles, memoryMb: number): Promise<PlayedAgain> {
  let memory = 0;
  const check = new CrossCheck(recording);
  const world = (session: GameSession): Simulation => {
    const sim = worldOf(session, files);
    check.watch(sim);
    return sim;
  };
  const run = await runRecording(recording, world, {
    onTick: (sim) => {
      check.watch(sim);
      const { tick } = sim;
      if (tick % MEMORY_CHECK_TICKS !== 0) return;
      memory = Math.max(memory, Math.round(process.memoryUsage.rss() / BYTES_PER_MB));
      if (memory > memoryMb) throw new OutOfMemory(`it took over ${memoryMb} MB by tick ${tick}`);
    },
  });
  const { tick, hash, ending, failure, refused } = run;
  const { footer } = recording;
  const [first] = refused;
  return {
    kind: 'played',
    tick,
    hash,
    ending:
      ending === null || ending.cause === null
        ? null
        : { tick: ending.tick, winner: ending.winner, cause: ending.cause },
    failure: failure === null ? null : shortened(failure),
    footer: footer === null ? null : { tick: footer.tick, hash: footer.hash },
    standings: check.standings(ending),
    strange: first === undefined ? null : { count: refused.length, seat: first.seat, tick: first.tick },
    memoryMb: memory,
  };
}

/** The world the players' clients built from the same session and files. */
function worldOf(session: GameSession, { ir, real, map }: GameFiles): Simulation {
  try {
    const lowered = lowerVerifiedMapScript(map, ir);
    return buildRelayedMapWorld(
      {
        map: lowerMapTerrain(decodeTerrain(readVerifiedMapDocuments(map).map), ir),
        ir,
        script: lowered?.script ?? null,
        entities: lowered?.entities ?? null,
        content: mergeRealContent(real).content,
        session,
        mapRulesFingerprint: map.fingerprint,
        missions: null,
        saveText: null,
        replayText: null,
      },
      null,
      null,
    ).sim;
  } catch (error) {
    throw new Refusal(`the match's world does not build: ${reasonOf(error)}`);
  }
}

/** A parser quotes what it stumbled on, which may be a player's name or words. */
const withoutQuotes = (reason: string): string => reason.replace(/["'`].*/s, '...');
const reasonOf = (error: unknown): string => shortened(errorMessage(error));
const shortened = (reason: string): string => reason.slice(0, MAX_REASON_LENGTH);
