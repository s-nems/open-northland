import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import type { ContentSet } from '@open-northland/data';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { diag } from '@open-northland/platform/log';
import {
  type ReplayCaptureFile,
  type ReplayCaptureOptions,
  type ReplayRoom,
  replaySlotKeyOf,
  replaySlotNameOf,
} from '@open-northland/world/session/save-files/replay';
import { answerWithin } from './answer-within.js';
import type { SaveOutcome } from './controller.js';
import type { ReplayStore } from './replay-store.js';

/** How long leaving a world waits for its recording before it leaves without it. */
const RECORD_ON_LEAVE_TIMEOUT_MS = 3000;

/** What a game nobody shared records of its room. */
const NO_ROOM: ReplayRoom = { players: [], chat: [] };

/** The running session's replay capture, made where the sim runs; null while it has run no tick. */
export type CaptureReplayFile = (options: ReplayCaptureOptions) => Promise<ReplayCaptureFile | null>;

/** The running session's replay, one slot of the replay store rewritten by each capture. */
export interface SessionRecording {
  /** Whether the session keeps a replay at all, so the result offers to record it. */
  readonly available: boolean;
  /** Record the session as it stands, under its auto name. */
  save(): Promise<SaveOutcome>;
  /** The recording as last written; null before the first one. */
  last(): Pick<ReplayCaptureFile, 'bytes' | 'mapId'> | null;
  /** Record the session as its world is left. Never rejects; a session that cannot answer in time is
   *  left without its last stretch. */
  onLeave(): Promise<void>;
}

export function createSessionRecording(deps: {
  readonly content: ContentSet;
  /** Absent for a session that keeps no replay. */
  readonly capture: CaptureReplayFile | undefined;
  readonly store: ReplayStore;
  /** When the running session began, which keys and names its slot; absent, the first capture stamps it,
   *  and the stamp holds for every later one. */
  readonly startedAt: number | undefined;
  /** The room a relayed session is played in, as it stands; absent for a single-player one. */
  readonly room: (() => ReplayRoom) | undefined;
}): SessionRecording {
  const { capture, content, store } = deps;
  if (capture === undefined)
    return {
      available: false,
      save: () => Promise.resolve({ kind: 'failed' }),
      last: () => null,
      onLeave: () => Promise.resolve(),
    };
  let startedAt = deps.startedAt;
  let last: ReplayCaptureFile | null = null;
  const write = async (): Promise<SaveOutcome> => {
    try {
      startedAt ??= Date.now();
      const file = await capture({
        savedAt: Date.now(),
        startedAt,
        irVersion: content.manifest.version,
        identity: {
          clientBuild: CLIENT_BUILD,
          gameVersion: GAME_VERSION,
          contentFingerprint: contentLobbyFingerprint(content),
        },
        ...(deps.room?.() ?? NO_ROOM),
      });
      if (file === null) return { kind: 'saved' };
      await store.write(replaySlotKeyOf(file.startedAt, file.seed), file.bytes, {
        name: replaySlotNameOf(file.mapId, file.startedAt),
        mapId: file.mapId,
        untilTick: file.untilTick,
        seed: file.seed,
        savedAt: file.savedAt,
        clientBuild: file.identity.clientBuild,
        gameVersion: file.identity.gameVersion,
      });
      last = file;
      return { kind: 'saved' };
    } catch (err) {
      diag.warn('save', `writing the session replay failed: ${String(err)}`);
      return { kind: 'failed' };
    }
  };
  let writes: Promise<SaveOutcome> = Promise.resolve({ kind: 'saved' });
  const save = (): Promise<SaveOutcome> => {
    // One capture at a time: a session's captures share a slot, so an earlier one finishing last
    // would overwrite the later recording.
    writes = writes.then(write);
    return writes;
  };
  return {
    available: true,
    save,
    last: () => last,
    async onLeave() {
      try {
        await answerWithin(save(), RECORD_ON_LEAVE_TIMEOUT_MS);
      } catch (err) {
        diag.warn('save', `the session is left without its last replay capture: ${String(err)}`);
      }
    },
  };
}
