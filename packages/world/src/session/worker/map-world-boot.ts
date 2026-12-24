import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import { mapLobbySlots } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { parseSavedSessionMetadata } from '@open-northland/lockstep';
import { DESCRIPTOR_WORLD } from '@open-northland/net-protocol';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { parseSaveGame, type SaveGame } from '@open-northland/sim';
import { resolveAiControlPolicy } from '../../game/match/ai-control-policy.js';
import { sessionMapScript } from '../../game/match/seat-tribes.js';
import { assertMapSessionSeats } from '../../game/match/session-roster.js';
import { mapSession } from '../../game/match/session-url.js';
import {
  buildMapWorldFromInputs,
  type MapWorldInputs,
  type MapWorldPlacements,
} from '../../game/world/map-world-inputs.js';
import { saveDocumentOf } from '../save-files/codec.js';
import { parseReplayDocument, type ReplayDocument, replayRefusalOn } from '../save-files/replay.js';
import { servedOverLoopback } from './loopback.js';
import type { RelayedBuild } from './net-world-port.js';
import type { WorkerSessionOptions } from './protocol.js';
import { servedOverReplay } from './replay.js';
import type { HostedBuild } from './serve.js';

/** The inputs a host builds its world from, the save it restores from held on its own side. */
export type MapWorldDocuments = Omit<MapWorldInputs, 'save'>;

/**
 * The worker's boot message: the inputs with the staged save as the text it was staged as, and a
 * staged replay's recording when the boot plays one back. The text crosses as one string; the parsed
 * save of the six-AI magiczny_las world at tick 40000 took about 200 ms of this thread's time to post.
 */
export interface MapWorkerBoot extends MapWorldDocuments {
  readonly saveText: string | null;
  readonly replayText: string | null;
}

/** The world a single-player session serves over the loopback transport, or plays back when the boot
 *  staged a replay. */
export function buildMapWorkerWorld(
  boot: MapWorkerBoot,
  options: WorkerSessionOptions,
): HostedBuild<MapWorldPlacements> {
  const { saveText, replayText, ...inputs } = boot;
  const replay = replayText === null ? null : parseReplayDocument(replayText);
  if (replay !== null) refuseForeignReplay(replay, inputs.content);
  const save = saveText === null ? null : parseSaveGame(saveDocumentOf(saveText));
  const world = buildMapWorldFromInputs({ ...inputs, save });
  if (replay === null) {
    return {
      ...servedOverLoopback(world, options),
      replaySource: {
        descriptor: inputs.session,
        fromTick: world.sim.tick,
        initialSaveText: saveText,
        roomMapFingerprint: null,
      },
    };
  }
  // A recording plays only on the terrain it was made on: the built world's own fingerprint names
  // the map this boot serves, whatever the search asked for.
  if (replay.mapFingerprint !== null && replay.mapFingerprint !== (world.sim.mapFingerprint ?? null)) {
    throw new Error(recordedByMessage(replay));
  }
  return servedOverReplay(world, options, replay);
}

/** What the boot halts with when a replay names another build than this one: the version that
 *  recorded it, which is all a player can act on. */
function recordedByMessage(replay: ReplayDocument): string {
  return `the replay was recorded on game version ${replay.identity.gameVersion}, which this build cannot play`;
}

/** A replay plays only on the build and content it was recorded on: a sim change without a format
 *  bump plays a different match, and only the build and content fingerprints name it. The map's
 *  own fingerprint is checked against the built world, and a room's fingerprints by the page that boots
 *  this worker. */
function refuseForeignReplay(replay: ReplayDocument, content: MapWorldInputs['content']): void {
  const here = { irVersion: IR_VERSION, clientBuild: CLIENT_BUILD, gameVersion: GAME_VERSION };
  if (replayRefusalOn(replay, here) !== null) throw new Error(recordedByMessage(replay));
  // A checkout without served content runs the sandbox catalog, whose fingerprint is checked on
  // the capture side only; a release build always serves content, which always stamps it.
  const recorded = replay.identity.contentFingerprint;
  if (content !== null && recorded !== null && recorded !== contentLobbyFingerprint(content)) {
    throw new Error(recordedByMessage(replay));
  }
}

/** A relayed session's world: restored from the snapshot the relay served, else from the boot's save
 *  or its descriptor. */
export function buildRelayedMapWorld(
  boot: MapWorkerBoot,
  snapshot: SaveGame | null,
  snapshotBytes: string | null,
): RelayedBuild<MapWorldPlacements> {
  assertMapSessionSeats(boot.session.seats, boot.script);
  const { saveText, replayText, ...inputs } = boot;
  if (replayText !== null) throw new Error('a relayed world never plays back a recording');
  if (snapshot !== null && snapshotBytes === null)
    throw new Error('a snapshot restore carries no bytes to record from');
  const save = snapshot ?? (saveText === null ? null : parseSaveGame(saveDocumentOf(saveText)));
  const world = buildMapWorldFromInputs({ ...inputs, save });
  const previous =
    save === null
      ? null
      : (parseSavedSessionMetadata(save.header.session)?.descriptor ??
        mapSession(
          new URLSearchParams(save.header.entry ?? ''),
          inputs.script === null ? [] : mapLobbySlots(inputs.script),
        ));
  const seated = sessionMapScript(inputs.session, inputs.script, inputs.ir);
  const initialSeatSetups =
    previous === null
      ? []
      : inputs.session.seats.map((seat) => ({
          previousMode: previous.seats.find((row) => row.player === seat.player)?.mode ?? ('idle' as const),
          command: {
            kind: 'setAiControl' as const,
            player: seat.player,
            enabled: seat.mode === 'computer' || seat.mode === 'map-ai',
            ...resolveAiControlPolicy(
              world.sim.content,
              seat.player,
              seated.script?.players ?? [],
              seated.world,
              seat.mode === 'computer' ? 'computer' : 'map-ai',
            ),
          },
        }));
  // The session keeps its own recording, as a single-player world does: one built from the descriptor
  // or the boot's save records from them, and one restored from a snapshot records from the
  // snapshot's compressed bytes, decoded when a capture composes its recording.
  const replaySource = {
    descriptor: inputs.session,
    fromTick: world.sim.tick,
    initialSaveText: snapshot === null ? saveText : null,
    initialSaveSnapshot: snapshot === null ? null : snapshotBytes,
    // A relayed world boots from the room's verified copy, whose fingerprint its inputs carry.
    roomMapFingerprint: inputs.mapRulesFingerprint ?? null,
  };
  return {
    ...world,
    replaySource,
    generation: save === null ? DESCRIPTOR_WORLD : save.header.tick,
    initialSeatSetups,
  };
}
