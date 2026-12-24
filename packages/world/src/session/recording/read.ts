import { type GameSession, OBSERVER_SEAT, parseGameSession } from '@open-northland/lockstep';
import {
  parseRecording,
  type RecordedSession,
  type Recording,
  recordedEndTick,
} from '@open-northland/net-protocol';
import { type LoggedCommand, parseCommandEnvelope } from '@open-northland/sim';
import { type ReplayBuild, replayDocumentTextOf, replaySessionOf } from '../save-files/replay.js';

/** Read a relay's recording. Throws on a file that is none, a whole line of it damaged or not. */
export function readRecording(text: string): Recording {
  return parseRecording(text, parseRecordedSession);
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

/** A command no client of the room applied: this build's sim refuses its envelope. */
export interface RefusedCommand {
  readonly tick: number;
  /** The seat that sent it, null for the relay's own. */
  readonly seat: number | null;
  readonly reason: string;
}

export interface RelayedLog {
  readonly untilTick: number;
  /** What the players and the relay sent up to that tick, as a `relayed` log. */
  readonly log: readonly LoggedCommand[];
  readonly refused: readonly RefusedCommand[];
}

/**
 * The recording's frames as the log a playback feeds to its world. An envelope the sim's validator
 * refuses is left out alone, the rest of its frame keeping their places, as every live client drops it
 * (`RelayTransport.take`).
 */
export function relayedLogOf(recording: Recording): RelayedLog {
  const untilTick = recordedEndTick(recording);
  const log: LoggedCommand[] = [];
  const refused: RefusedCommand[] = [];
  for (const entry of recording.entries) {
    if (entry.kind !== 'frame' || entry.tick > untilTick) continue;
    for (const { envelope, sequence } of entry.commands) {
      try {
        log.push({ ...parseCommandEnvelope(envelope), applyTick: entry.tick, sequence });
      } catch (err) {
        refused.push({
          tick: entry.tick,
          seat: envelope.origin === 'player' ? envelope.player : null,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
  return { untilTick, log, refused };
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
