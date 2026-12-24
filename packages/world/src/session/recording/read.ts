import {
  type GameSession,
  OBSERVER_SEAT,
  parseGameSession,
  type ReplaySource,
  type TickFrame,
} from '@open-northland/lockstep';
import {
  parseRecording,
  type RecordedFrame,
  type RecordedSession,
  type Recording,
  recordedEndTick,
  type WireCommand,
} from '@open-northland/net-protocol';
import { parseCommandEnvelope } from '@open-northland/sim';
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

/** The frames of a recording {@link readRecording} read, for a playback of the world that stands at `fromTick`.
 *  Each is decoded on its own tick, as the orders of a long war together take many times the file's size. */
export class RecordedFrames implements ReplaySource {
  readonly endTick: number;
  private readonly frames = new Map<number, RecordedFrame>();

  constructor(
    recording: Recording,
    private readonly fromTick: number,
  ) {
    // The world is built at a tick of its own, which a recording cut short may not have reached.
    this.endTick = Math.max(recordedEndTick(recording), fromTick);
    for (const entry of recording.entries) if (entry.kind === 'frame') this.frames.set(entry.tick, entry);
  }

  take(tick: number): TickFrame | null {
    if (tick <= this.fromTick || tick > this.endTick) return null;
    const commands = this.frames.get(tick)?.commands ?? [];
    return {
      tick,
      commands: commands.map(({ envelope, sequence }) => ({
        envelope: parseCommandEnvelope(envelope),
        sequence,
      })),
    };
  }
}

/** The same as the text of a `relayed` log, which never holds more than one frame decoded. */
function relayedLogText({ entries }: Recording, untilTick: number): string {
  const logged: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'frame' || entry.tick > untilTick) continue;
    for (const { envelope, sequence } of entry.commands) {
      logged.push(JSON.stringify({ ...parseCommandEnvelope(envelope), applyTick: entry.tick, sequence }));
    }
  }
  return `[${logged.join(',')}]`;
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
  const untilTick = recordedEndTick(recording);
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
    logText: relayedLogText(recording, untilTick),
  });
}
