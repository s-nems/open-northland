import { MAX_CHAT_LENGTH, MAX_RECORDING_BYTES, TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { RankedTraffic } from '../../../src/relay/ranked/traffic.js';
import { seatCommand, TOKEN_B } from '../../support/message-stage.js';
import { play, runningMatch } from '../../support/ranked-match.js';
import { refusal } from '../../support/ranked-room.js';

const KIB = 1024;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
/** What an attack-move order to a thousand soldiers takes as JSON. */
const ARMY_ORDER_BYTES = 34_089;
/** The heaviest line the protocol takes: three UTF-8 bytes for each of its characters. */
const LONGEST_LINE = '北'.repeat(MAX_CHAT_LENGTH);
/** More than the recording's own fields around a line of chat. */
const CHAT_FIELDS_BYTES = 200;

describe('what a ranked player may send', () => {
  it('leaves a thousand soldiers under orders twice a second through a long battle', () => {
    const traffic = new RankedTraffic();
    for (let now = 0; now < 4 * MINUTE_MS; now += SECOND_MS / 2)
      expect(traffic.order('ania', ARMY_ORDER_BYTES, now)).toBe(true);
  });

  it('fits the recording of a long match even when both send all they may', () => {
    const traffic = new RankedTraffic();
    let recorded = 0;
    for (let now = 0; now < 150 * MINUTE_MS; now += SECOND_MS)
      for (const token of ['ania', 'bjorn']) {
        for (const bytes of [400 * KIB, 10 * KIB, KIB])
          while (traffic.order(token, bytes, now)) recorded += bytes;
        for (const text of [LONGEST_LINE, 'x'])
          while (traffic.line(token, text, now)) recorded += Buffer.byteLength(text) + CHAT_FIELDS_BYTES;
      }
    expect(recorded).toBeGreaterThan(MAX_RECORDING_BYTES / 2);
    expect(recorded).toBeLessThan(MAX_RECORDING_BYTES);
  });
});

describe('a flood in a ranked match', () => {
  const garbage = (tick: number) => ({
    kind: 'command',
    envelope: { v: 2, origin: 'player', player: 1, command: { kind: 'noise', pad: 'x'.repeat(400 * KIB) } },
    fromTick: tick,
  });

  it('is refused to the one who sends it, also over a new connection, and not to the opponent', () => {
    const s = runningMatch();
    const peers = [s.a, s.b];
    const recordedBytes = () => s.host.lines.reduce((sum, [, line]) => sum + line.length, 0);
    for (let round = 0; round < 40; round++) {
      s.b.send(garbage(s.b.last('frame')?.tick ?? 0));
      play(s, peers, TICK_MS);
    }
    expect(refusal(s.b)).toEqual({ code: 'commandBudget' });
    const before = recordedBytes();
    s.relay.disconnect(s.b.handle);
    const back = s.introduce(TOKEN_B, 'Bjorn');
    const tick = s.a.last('frame')?.tick ?? 0;
    back.send({ kind: 'loaded', tick, world: 0 });
    back.send(garbage(tick));
    expect(refusal(back)).toEqual({ code: 'commandBudget' });
    s.a.send(seatCommand(0));
    play(s, [s.a, back], SECOND_MS);
    expect(s.a.of('rejected')).toEqual([]);
    expect(recordedBytes() - before).toBeLessThan(KIB);
  });

  it('of chat ends in a refusal the same way', () => {
    const s = runningMatch();
    for (let line = 0; line < 40; line++) s.b.send({ kind: 'chat', text: LONGEST_LINE });
    expect(refusal(s.b)).toEqual({ code: 'retryTooSoon' });
    const heard = s.a.of('chat').length;
    s.relay.disconnect(s.b.handle);
    const back = s.introduce(TOKEN_B, 'Bjorn');
    back.send({ kind: 'chat', text: LONGEST_LINE });
    expect(s.a.of('chat')).toHaveLength(heard);
    s.a.send({ kind: 'chat', text: 'gg' });
    expect(s.a.of('chat')).toHaveLength(heard + 1);
  });
});
