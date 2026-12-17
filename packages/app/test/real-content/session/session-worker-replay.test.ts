import { existsSync } from 'node:fs';
import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { exportSaveGame, playerCommand, serializeSaveGame } from '@open-northland/sim';
import {
  buildMapWorldFromInputs,
  type MapWorldInputs,
} from '@open-northland/world/game/world/map-world-inputs';
import { decodeSaveText } from '@open-northland/world/session/save-files/codec';
import {
  parseReplayDocument,
  type ReplayDocument,
  replaySessionOf,
} from '@open-northland/world/session/save-files/replay';
import type { MapWorkerBoot } from '@open-northland/world/session/worker/map-world-boot';
import type { WorkerSession } from '@open-northland/world/session/worker/worker-session';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bundleTestWorker,
  pumpUntil,
  pumpWhile,
  SILENT_STALL_REPORTS,
  startTestSession,
} from '../../support/session-worker/start-worker.js';
import { hasRealIr } from '../helpers.js';
import { realMapPath, realMapWorldInputs } from '../real-map-world.js';

/**
 * A played session records through the served session's own capture and plays back in a second worker
 * to the hash the recording took: a person's orders beside the AI seats' commands, from the map's
 * first tick and from a loaded save.
 */

const MAP_ID = 'magiczny_las';
const HUMAN_SEAT = 0;
const SEARCH = `map=${MAP_ID}&player=${HUMAN_SEAT}&computer=1,2&seed=7`;
const RUN_TICKS = 200;
const FAST_SPEED = 16;
const ORDER_EVERY_FRAMES = 5;
const ORDERS = 6;
const SAVE_AT_TICKS = 120;
const MAP_TIMEOUT_MS = 240_000;

function workerBoot(
  { save: _parsed, ...inputs }: MapWorldInputs,
  saveText: string | null,
  replayText: string | null,
): MapWorkerBoot {
  return { ...inputs, saveText, replayText };
}

/** Play `ticks` ticks with the seat's orders among them, then hold the session on a settled tick. */
async function playWithOrders(session: WorkerSession<null>, ticks: number): Promise<void> {
  const start = session.host.tick;
  let frames = 0;
  let submitted = 0;
  await pumpUntil(session, () => {
    if (++frames % ORDER_EVERY_FRAMES === 0 && submitted < ORDERS) {
      session.driver.submit(
        playerCommand(HUMAN_SEAT, {
          kind: 'setAssistantCounter',
          player: HUMAN_SEAT,
          counter: 'extraMen',
          value: ++submitted,
          infinite: false,
        }),
      );
    }
    return session.host.tick >= start + ticks;
  });
  session.driver.setPaused(true);
  await pumpWhile(session, session.host.settled());
}

async function captureOf(
  session: WorkerSession<null>,
  inputs: MapWorldInputs,
): Promise<{ readonly text: string; readonly document: ReplayDocument }> {
  if (inputs.content === null) throw new Error('the real map loaded no content to stamp');
  const file = await session.captureReplayFile({
    savedAt: 1764240000000,
    startedAt: 1764239000000,
    irVersion: inputs.content.manifest.version,
    identity: {
      clientBuild: CLIENT_BUILD,
      gameVersion: GAME_VERSION,
      contentFingerprint: contentLobbyFingerprint(inputs.content),
    },
  });
  if (file === null) throw new Error('the session ran no tick to record');
  const text = await decodeSaveText(file.bytes);
  return { text, document: parseReplayDocument(text) };
}

describe.runIf(hasRealIr() && existsSync(realMapPath(MAP_ID)))(
  'a served session plays its capture back',
  () => {
    let bundle: Awaited<ReturnType<typeof bundleTestWorker>>;
    let inputs: MapWorldInputs;
    beforeAll(async () => {
      [bundle, inputs] = await Promise.all([bundleTestWorker(), realMapWorldInputs(SEARCH)]);
    }, MAP_TIMEOUT_MS);
    afterAll(() => bundle.dispose());

    /** Watch the capture in a second worker, as the boot stages it, and return where it ended. */
    async function watch(text: string, document: ReplayDocument): Promise<{ tick: number; hash: string }> {
      const mismatches: number[] = [];
      const playback = await startTestSession(
        bundle.path,
        {
          kind: 'map',
          boot: workerBoot(
            { ...inputs, session: replaySessionOf(document.descriptor) },
            document.initialSave === null ? null : JSON.stringify(document.initialSave),
            text,
          ),
        },
        { speed: FAST_SPEED, paused: false },
        { ...SILENT_STALL_REPORTS, replayMismatch: (mismatch) => mismatches.push(mismatch.tick) },
      );
      try {
        await pumpUntil(playback, () => playback.host.tick >= document.untilTick);
        await pumpWhile(playback, playback.host.settled());
        expect(mismatches).toEqual([]);
        // The recording ends the playback: more frames step nothing past its last tick.
        await pumpUntil(playback, () => true);
        return await playback.host.hashState();
      } finally {
        playback.dispose();
      }
    }

    it("reproduces a session with a person's orders beside the AI seats", {
      timeout: MAP_TIMEOUT_MS,
    }, async () => {
      const session = await startTestSession(
        bundle.path,
        { kind: 'map', boot: workerBoot(inputs, null, null) },
        { speed: FAST_SPEED, paused: false },
      );
      try {
        await playWithOrders(session, RUN_TICKS);
        const recorded = await session.host.hashState();
        const { text, document } = await captureOf(session, inputs);
        expect(document.initialSave).toBeNull();
        expect({ tick: document.untilTick, hash: document.stateHash }).toEqual(recorded);
        const origins = new Set(document.log.map((entry) => entry.origin));
        expect(origins.has('player')).toBe(true);
        expect(origins.size).toBeGreaterThan(1);
        expect(await watch(text, document)).toEqual(recorded);
      } finally {
        session.dispose();
      }
    });

    it('reproduces a session continued from a loaded save', { timeout: MAP_TIMEOUT_MS }, async () => {
      const source = buildMapWorldFromInputs(inputs).sim;
      source.run(SAVE_AT_TICKS);
      const saveText = serializeSaveGame(exportSaveGame(source, { mapId: MAP_ID }));
      const session = await startTestSession(
        bundle.path,
        { kind: 'map', boot: workerBoot(inputs, saveText, null) },
        { speed: FAST_SPEED, paused: false },
      );
      try {
        await playWithOrders(session, RUN_TICKS);
        const recorded = await session.host.hashState();
        const { text, document } = await captureOf(session, inputs);
        expect(document.fromTick).toBe(source.tick);
        expect(document.initialSave).not.toBeNull();
        expect(await watch(text, document)).toEqual(recorded);
      } finally {
        session.dispose();
      }
    });
  },
);
