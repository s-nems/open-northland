import {
  MAX_CHAT_LENGTH,
  MAX_RECORDING_BYTES,
  type PlayerWireEnvelope,
  packCommand,
  RANKED_COUNTDOWN_MS,
  TICK_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { costOf, RankedTraffic } from '../../../src/relay/ranked/traffic.js';
import { seatCommand, TOKEN_B } from '../../support/message-stage.js';
import { play, runningMatch } from '../../support/ranked-match.js';
import { refusal } from '../../support/ranked-room.js';

const KIB = 1024;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
/** Every so often a player at war orders the army about, without a rest. */
const ORDER_EVERY_MS = 2 * SECOND_MS;
/** An attack-move as the client sends it: soldiers of all ages front to back, each with a place of its own. */
function march(soldiers: number): PlayerWireEnvelope {
  const files = Math.ceil(Math.sqrt(soldiers));
  const members = Array.from({ length: soldiers }, (_, i) => ({
    entity: 12_000 + ((i * 7919) % 30_011),
    x: 300 + ((i * 3) % files),
    y: 420 + 2 * Math.floor(i / files),
  }));
  const command = { kind: 'attackMoveUnitGroup', members } as { readonly kind: string };
  return { v: 2, origin: 'player', player: 1, command };
}
/** The worst a player can send: `rows` members, each as good as nothing in the recording. */
function sameSoldier(rows: number): PlayerWireEnvelope {
  const members = Array.from({ length: rows }, () => ({ entity: 12_345, x: 300, y: 420 }));
  return {
    v: 2,
    origin: 'player',
    player: 1,
    command: { kind: 'moveUnitGroup', members } as { kind: string },
  };
}
/** One long word, which no packing makes shorter. */
function garbageOf(bytes: number): PlayerWireEnvelope {
  const command = { kind: 'noise', pad: 'x'.repeat(bytes) } as { readonly kind: string };
  return { v: 2, origin: 'player', player: 1, command };
}
const recordedBytes = (envelope: PlayerWireEnvelope): number =>
  Buffer.byteLength(JSON.stringify(packCommand({ envelope, sequence: 0 })));
/** The heaviest line the protocol takes: three UTF-8 bytes for each of its characters. */
const LONGEST_LINE = '北'.repeat(MAX_CHAT_LENGTH);
/** More than the recording's own fields around a line of chat. */
const CHAT_FIELDS_BYTES = 200;

describe('what a ranked player may send', () => {
  it('leaves a thousand soldiers under orders twice a second through a long battle', () => {
    const traffic = new RankedTraffic();
    const cost = costOf(march(1000));
    for (let now = 0; now < 4 * MINUTE_MS; now += SECOND_MS / 2) {
      expect(traffic.hasRoom('ania', cost, now)).toBe(true);
      traffic.ordered('ania', cost, now);
    }
  });

  it('leaves an army of several hundred under orders through a war of three hours', () => {
    const traffic = new RankedTraffic();
    const cost = costOf(march(500));
    for (let now = 0; now < 3 * HOUR_MS; now += ORDER_EVERY_MS) {
      expect(traffic.hasRoom('ania', cost, now)).toBe(true);
      traffic.ordered('ania', cost, now);
    }
  });

  it('fits the recording of a long match even when both send all they may', () => {
    const traffic = new RankedTraffic();
    let recorded = 0;
    let kept = 0;
    const flood = [garbageOf(400 * KIB), march(300), sameSoldier(300), garbageOf(KIB)].map((envelope) => ({
      cost: costOf(envelope),
      json: JSON.stringify(envelope).length,
      line: recordedBytes(envelope),
    }));
    for (let now = 0; now < 3 * HOUR_MS; now += SECOND_MS)
      for (const token of ['ania', 'bjorn']) {
        for (const { cost, json, line } of flood)
          for (; traffic.hasRoom(token, cost, now); traffic.ordered(token, cost, now)) {
            recorded += line;
            kept += json;
          }
        for (const text of [LONGEST_LINE, 'x'])
          while (traffic.line(token, text, now)) recorded += Buffer.byteLength(text) + CHAT_FIELDS_BYTES;
      }
    expect(recorded).toBeGreaterThan(MAX_RECORDING_BYTES / 2);
    expect(recorded).toBeLessThan(MAX_RECORDING_BYTES);
    expect(kept).toBeLessThan(4 * MAX_RECORDING_BYTES);
  });

  it('charges no order the game refused', () => {
    const s = runningMatch();
    const flood = { kind: 'command', envelope: garbageOf(400 * KIB), fromTick: 0 };
    s.b.send({ kind: 'clock', paused: true });
    for (let sent = 0; sent < 20; sent++) s.b.send(flood);
    expect(refusal(s.b)).toEqual({ code: 'gamePaused' });
    s.b.send({ kind: 'clock', paused: false });
    play(s, [s.a, s.b], RANKED_COUNTDOWN_MS + TICK_MS);
    const refused = s.b.of('rejected').length;
    s.b.send({ ...flood, fromTick: s.b.last('frame')?.tick ?? 0 });
    expect(s.b.of('rejected')).toHaveLength(refused);
  });
});

describe('a flood in a ranked match', () => {
  const garbage = (tick: number) => ({
    kind: 'command',
    envelope: garbageOf(400 * KIB),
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
