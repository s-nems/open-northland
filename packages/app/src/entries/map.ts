import { scheduleFaultDrills } from '@open-northland/client-shell/diag/capture/drills';
import { bindDisplayMode } from '@open-northland/client-shell/page/fullscreen';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { foreignRoomFile } from '@open-northland/content/lobby-identity';
import { servedMap } from '@open-northland/content/map-source/index';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { formatMessage, messages } from '@open-northland/i18n';
import { type GameSession, isSpectator, localPlayerOf } from '@open-northland/lockstep';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { hasDebugFlag } from '@open-northland/platform/debug-flags';
import { diag } from '@open-northland/platform/log';
import { formatSearch, introParam, SUB_MAP_PARAM } from '@open-northland/platform/url-params';
import { HASH_TRACE_DEBUG_FLAG } from '@open-northland/world/diag/session';
import type { SessionRosterSlot } from '@open-northland/world/game/match/session-url';
import {
  drawSessionSeed,
  mapIdParam,
  mapSession,
  seedParam,
  subMapIdParam,
} from '@open-northland/world/game/match/session-url';
import {
  type ReplayDocument,
  replayRefusalOn,
  replaySessionOf,
} from '@open-northland/world/session/save-files/replay';
import type { MapWorkerBoot, MapWorldDocuments } from '@open-northland/world/session/worker/map-world-boot';
import { endpointPort } from '@open-northland/world/session/worker/port';
import { startWorkerSession, type WorkerSession } from '@open-northland/world/session/worker/worker-session';
import { haltOnFailedRestore, haltOnUnknownSubMap } from '@open-northland/world-view/runtime/world/halt';
import { type StagedSession, takeStagedSession } from '../view/runtime/save-load/index.js';
import { playbackRoomOf } from '../view/runtime/save-load/replay-room.js';
import { worldTokenOf } from '../view/runtime/save-load/world-names.js';
import { assembleMapWorld, type HostedMapWorld, presentMapWorld } from './map/boot.js';
import { replayedMatch } from './map/replayed-match.js';
import { workerReports } from './map/worker-reports.js';

export { MAP_BOOT_PHASES, RELAYED_MAP_BOOT_PHASES } from './map/boot.js';

import type { MapWorldPlacements } from '@open-northland/world/game/world/map-world-inputs';

/** A world whose sim, driver and clock run in the session worker. */
interface WorkerMapWorld extends HostedMapWorld {
  readonly worker: WorkerSession<MapWorldPlacements>;
}

/** The decoded-map entry (`?map=<id>`, a sub-map of it with `&subMap=<id>`): the search describes the
 *  session, which a worker runs as a single-player game over the loopback transport. A boot that
 *  staged a replay instead plays the recording back, whose own descriptor, not the search, describes
 *  the session. */
export async function renderMap(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<void> {
  // This boot's session start, which keys and names the replay its recording writes.
  const startedAt = Date.now();
  // A sub-mission swaps this document's entry, so the binding ends with the world, not the document.
  const scope = new AbortController();
  bindDisplayMode(params, undefined, scope.signal);
  const urlMapId = mapIdParam(params);
  const urlSubMapId = subMapIdParam(params);
  const subMapParam = params.get(SUB_MAP_PARAM);
  // Refused before the staged session is taken, which a fallback to the main map would consume.
  if (subMapParam !== null && urlSubMapId === null) {
    scope.abort();
    haltOnUnknownSubMap(urlMapId, subMapParam);
    return;
  }
  // The files the boot reads and the rules a staged save is held to, from one read of the map list.
  const urlServed = urlMapId === null ? undefined : await servedMap(urlMapId);
  // Consumed before any other boot work: a staged session that fails from here on halts the boot
  // rather than silently starting a fresh world.
  let staged: StagedSession;
  try {
    staged = await takeStagedSession(
      worldTokenOf({ mapId: urlMapId, subMapId: urlSubMapId }),
      urlServed?.rules ?? null,
    );
  } catch (err) {
    scope.abort();
    haltOnFailedRestore(err);
    return;
  }
  const replayDocument = staged.replay?.document ?? null;
  if (replayDocument !== null) {
    const halt = (message: string, detail?: string): void => {
      scope.abort();
      haltOnFailedRestore(new Error(message), detail);
    };
    if (replayDocument.descriptor.world.kind !== 'map') {
      halt('only a map session records a replay this boot can play');
      return;
    }
    // A build cannot reproduce a run its build or content moved under, so the recording refuses it
    // before the worker stands up; the message names the version that recorded it.
    const refusal = replayRefusalOn(replayDocument, {
      irVersion: IR_VERSION,
      clientBuild: CLIENT_BUILD,
      gameVersion: GAME_VERSION,
    });
    if (refusal !== null) {
      const version = replayDocument.identity.gameVersion;
      halt(
        `the replay was recorded on game version ${version}, which this build cannot play`,
        formatMessage(messages().saveList.replayOtherVersion, { version }),
      );
      return;
    }
  }
  const replayWorldId =
    replayDocument !== null && replayDocument.descriptor.world.kind === 'map'
      ? replayDocument.descriptor.world.mapId
      : null;
  const mapId = replayWorldId ?? urlMapId;
  // A recording names a map, never a sub-map of it: a sub-map world records none (below).
  const subMapId = replayDocument === null ? urlSubMapId : null;
  // A match named without a seed draws one into the address, so its link replays the match. A staged
  // replay's seed is the one its session was recorded with, never a fresh draw.
  if (replayDocument === null && seedParam(params) === null) {
    params.set('seed', String(drawSessionSeed()));
    replaceEntryUrl(formatSearch(params));
  }
  const stagedSave = staged.save;
  const replay = staged.replay;
  // A replay opened on another address than its own map reads that map's files.
  const served = mapId === null || mapId === urlMapId ? urlServed : await servedMap(mapId);
  if (replayDocument !== null) {
    const { roomContentFingerprint: content, roomMapFingerprint: map } = replayDocument;
    const held = mapId === null || served === undefined ? null : { id: mapId, served };
    const foreign = await foreignRoomFile({ content, map }, held);
    if (foreign !== null) {
      scope.abort();
      haltOnFailedRestore(
        new Error(`the replay's room played another version of the ${foreign}`),
        foreign === 'map' ? messages().saveList.replayOtherMap : undefined,
      );
      return;
    }
  }
  const room = replayDocument === null ? null : playbackRoomOf(replayDocument);
  // Held outside the boot so a boot that fails after the worker stood up still ends it.
  const booted: { session: WorkerSession<MapWorldPlacements> | null } = { session: null };
  const hostWorld = async (inputs: MapWorldDocuments): Promise<WorkerMapWorld> => {
    const worker = new Worker(new URL('./map/sim-worker.ts', import.meta.url), { type: 'module' });
    const port = endpointPort(worker, () => worker.terminate());
    const session = await startWorkerSession<MapWorkerBoot, MapWorldPlacements>(
      port,
      { ...inputs, saveText: staged.text, replayText: replay?.text ?? null },
      {
        speed: inputs.session.speed,
        paused: replayDocument === null && stagedSave !== null && !staged.resume,
        // A spectator sees the whole map; its seat pick asks for its masks. A replayed session plays
        // back as one: its recording decides every command.
        fogSeat: isSpectator(inputs.session) ? null : localPlayerOf(inputs.session),
        diagnostics: hasDebugFlag(params, HASH_TRACE_DEBUG_FLAG),
        pauseOnSubMission: replayDocument === null,
      },
      workerReports('sim-worker'),
    );
    booted.session = session;
    diag.info('boot', 'sim worker ready', { ...session.boot });
    return {
      worker: session,
      host: session.host,
      placements: session.extras,
      matchRules: session.matchRules,
      seed: session.seed,
      workerLog: session.workerLog,
    };
  };
  const world = await assembleMapWorld(canvas, params, {
    hostWorld,
    mapId,
    ...(subMapId === null ? {} : { subMapId }),
    ...(served === undefined ? {} : { served }),
    stagedSave,
    stagedReplay: replayDocument !== null,
    restage: staged.restage,
    sessionFor: (roster) => mapSessionOf(replayDocument, params, roster),
  }).catch((err: unknown) => {
    booted.session?.dispose();
    throw err;
  });
  if (world === null) {
    booted.session?.dispose();
    scope.abort();
    return;
  }
  const { worker } = world.hosted;
  const view = await presentMapWorld(world, {
    driver: worker.driver,
    offThreadTickCost: worker.offThreadTickCost,
    captureSaveFile: worker.captureSaveFile,
    // A playback keeps no replay of its own: the recording is the only command source it admits.
    // Neither does a world under `?missions=`, a local diagnostic no recording carries, nor a sub-map
    // world, whose recording would name only its map and play back on the map's main world.
    ...(replay === null && !params.has('missions') && subMapId === null
      ? { captureReplayFile: worker.captureReplayFile }
      : {}),
    sessionStartedAt: startedAt,
    replayPlayback: replayDocument !== null,
    ...(replayDocument !== null ? { replayUntilTick: replayDocument.untilTick } : {}),
    ...(replay === null || replay.match === null
      ? {}
      : { replayedMatch: replayedMatch(replay.match, replay.document.descriptor.speed) }),
    ...(room !== null ? { replayChat: room.chat, playerNickOf: room.nickOf, seatedNickOf: room.nickOf } : {}),
    introAtStart: replayDocument === null && stagedSave === null && introParam(params),
  }).catch((err: unknown) => {
    worker.dispose();
    throw err;
  });
  const end = (): void => {
    worker.dispose();
    scope.abort();
  };
  // The view may have ended while the intro or the boot's finish was awaited.
  if (view.lifetime.aborted) end();
  else {
    view.lifetime.addEventListener('abort', end, { once: true });
    // A release build drops the drills with this branch.
    if (import.meta.env.DEV) scheduleFaultDrills(params, worker.crashDrill, view.lifetime);
  }
}

/** The session a replayed boot plays on: the recording's world, watched as a spectator. */
function mapSessionOf(
  replayDocument: ReplayDocument | null,
  params: URLSearchParams,
  roster: readonly SessionRosterSlot[],
): GameSession {
  if (replayDocument !== null) return replaySessionOf(replayDocument.descriptor);
  return mapSession(params, roster);
}
