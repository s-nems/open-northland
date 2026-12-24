import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  type RecordingFooter,
  type RecordingStart,
  RecordingWriter,
  type WireFrame,
} from '@open-northland/net-protocol';

export const RECORDED_SESSION: GameSession = {
  world: { kind: 'map', mapId: 'magical-forest' },
  seed: 5,
  seats: [
    { player: 0, mode: 'human', color: 3 },
    { player: 1, mode: 'human', color: 4 },
  ],
  localSeat: 0,
  rules: NO_RULE_OVERRIDES,
  speed: 3,
};

export const RECORDING_START: RecordingStart = {
  match: 'm1',
  startedAt: 1_764_239_000_000,
  session: RECORDED_SESSION,
  players: [
    { seat: 0, nick: 'Ania', flag: 'PL', account: 'account0' },
    { seat: 1, nick: 'Bartek', account: null },
  ],
  identity: { client: 'test-build', version: '9.9.9-test', content: 'a'.repeat(64), map: 'b'.repeat(64) },
};

/** The text of a recording of `frames`, its chat and pauses written by `say` before them. */
export function recordingText(
  frames: readonly WireFrame[],
  footer: Omit<RecordingFooter, 'kind'> | null,
  say: (writer: RecordingWriter) => void = () => undefined,
): string {
  const lines: string[] = [];
  const writer = new RecordingWriter((line) => lines.push(line), RECORDING_START);
  say(writer);
  for (const frame of frames) writer.frame(frame);
  if (footer !== null) writer.finish(footer);
  return lines.join('');
}
