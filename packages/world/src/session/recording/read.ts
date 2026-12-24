import { type GameSession, OBSERVER_SEAT, parseGameSession } from '@open-northland/lockstep';
import {
  parseRecording,
  type RecordedSession,
  type Recording,
  type RefusedCommand,
  recordedEndTick,
  type WireCommand,
} from '@open-northland/net-protocol';
import { type LoggedCommand, parseCommandEnvelope } from '@open-northland/sim';
import { type ReplayBuild, replayDocumentTextOf, replaySessionOf } from '../save-files/replay.js';

/** Read a relay's recording. Throws on a file that is none, a whole line of it damaged or not. An envelope
 *  the sim's validator refuses is left out alone, as every live client drops it (`RelayTransport.take`). */
export function readRecording(text: string): Recording {
  return parseRecording(text, parseRecordedSession, isCommand);
}

function isCommand(envelope: WireCommand['envelope']): boolean {
  try {
    parseCommandEnvelope(envelope);
    return true;
  } catch {
    return false;
  }
}

/** The descriptor's parser wants a client's own seat, which a recording leaves out. */
function parseRecordedSession(value: unknown): RecordedSession {
  if (typeof value !== 'object' || value === null) throw new Error('header.session: expected an object');
  const { localSeat: _localSeat, ...session } = parseGameSession({ ...value, localSeat: OBSERVER_SEAT });
  return session;
}

/** The session a playback of the recording builds its world from: a spectator's. */
export function recordedSession({ header }: Pick<Recording, 'header'>): GameSession {
  return replaySessionOf({ ...header.session, localSeat: OBSERVER_SEAT });
}

export interface RelayedLog {
  readonly untilTick: number;
  /** What the players and the relay sent up to that tick, as a `relayed` log. */
  readonly log: readonly LoggedCommand[];
  /** What was left out of it. */
  readonly refused: readonly RefusedCommand[];
}

/** The frames of a recording {@link readRecording} read, as the log a playback feeds to its world. */
export function relayedLogOf(recording: Recording): RelayedLog {
  const untilTick = recordedEndTick(recording);
  const log: LoggedCommand[] = [];
  for (const entry of recording.entries) {
    if (entry.kind !== 'frame' || entry.tick > untilTick) continue;
    for (const { envelope, sequence } of entry.commands) {
      log.push({ ...parseCommandEnvelope(envelope), applyTick: entry.tick, sequence });
    }
  }
  return { untilTick, log, refused: recording.refused.filter(({ tick }) => tick <= untilTick) };
}

/** A recording another build played, which `version` of the game names. */
export class RecordedOnOtherBuild extends Error {
  constructor(readonly version: string) {
    super(`the recording was played on game version ${version}, which this build cannot play`);
  }
}

/**
 * The replay document the recording plays back as, on the build `on`. It keeps the relay's frames as
 * a `relayed` log: the complete log would take running the whole game before anyone could watch it.
 *
 * A relay knows neither the save format nor the content version its players ran. Both are compiled into
 * the client build the header names, so only that build may convert, and stamps its own. Throws
 * {@link RecordedOnOtherBuild} on any other, and for a game resumed from a save, which the recording
 * does not carry.
 */
export function replayTextOf(recording: Recording, on: ReplayBuild): string {
  const { header, entries, footer } = recording;
  const { identity } = header;
  if (identity.client !== on.clientBuild || identity.version !== on.gameVersion)
    throw new RecordedOnOtherBuild(identity.version);
  if (header.session.initialSave !== undefined)
    throw new Error('the recording starts from a saved game it does not carry');
  const { untilTick, log } = relayedLogOf(recording);
  return replayDocumentTextOf({
    savedAt: footer?.at ?? header.startedAt,
    startedAt: header.startedAt,
    irVersion: on.irVersion,
    identity: {
      clientBuild: identity.client,
      gameVersion: identity.version,
      contentFingerprint: null,
    },
    // The room compared files as they are served; the content and terrain a sim is built of, a relay
    // never saw.
    mapFingerprint: null,
    roomMapFingerprint: identity.map,
    roomContentFingerprint: identity.content,
    stateHash: footer?.hash ?? null,
    descriptor: recordedSession(recording),
    players: header.players.map(({ account: _account, ...player }) => player),
    chat: entries.flatMap((entry) => {
      if (entry.kind !== 'chat') return [];
      const { kind: _kind, ...line } = entry;
      return [line];
    }),
    untilTick,
    initialSaveText: null,
    logKind: 'relayed',
    logText: JSON.stringify(log),
  });
}
