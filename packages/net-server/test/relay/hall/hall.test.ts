import { MAX_HALL_CHAT_LINES } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { HALL_CHAT_KEPT_MS, Hall } from '../../../src/relay/hall/hall.js';
import { HALL_RECORD_VERSION, parseHallRecord } from '../../../src/relay/hall/record.js';

const NOW = Date.UTC(2026, 9, 25, 12);

describe('hall', () => {
  it('catches a listener up on the lines said since it last heard, wholly once some are gone', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('Ania', 'heard', NOW);
    const heard = hall.said;
    for (let i = 0; i < 3; i++) hall.say('Bartek', `${i}`, NOW);
    expect(hall.history(NOW, heard)).toEqual({
      kind: 'hallChatHistory',
      lines: ['0', '1', '2'].map((text) => ({ from: 'Bartek', text, at: NOW })),
      replaces: false,
    });
    for (let i = 0; i < MAX_HALL_CHAT_LINES; i++) hall.say('Celina', `${i}`, NOW);
    expect(hall.history(NOW, heard)).toMatchObject({
      replaces: true,
      lines: { length: MAX_HALL_CHAT_LINES },
    });
  });

  it('keeps the newest chat lines within their age, oldest first', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('Ania', 'stara', NOW - HALL_CHAT_KEPT_MS);
    for (let i = 0; i <= MAX_HALL_CHAT_LINES; i++) hall.say('Bartek', `${i}`, NOW - 1000 + i);
    const { lines } = hall.history(NOW, null);
    expect(lines).toHaveLength(MAX_HALL_CHAT_LINES);
    expect(lines[0]?.text).toBe('1');
    expect(lines.at(-1)?.text).toBe(String(MAX_HALL_CHAT_LINES));
    expect(new Hall(null, () => undefined).history(NOW, null).lines).toEqual([]);
  });

  it('puts lines of another relay after its own, and older ones where they belong', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('Ania', 'dzień dobry', NOW);
    const heard = hall.said;
    const from = (relay: string, text: string, at: number) => ({ id: text, from: 'Mei', text, at, relay });
    expect(hall.hear([from('ap', 'hello', NOW - 1000)])).toEqual([
      { from: 'Mei', text: 'hello', at: NOW - 1000, relay: 'ap' },
    ]);
    expect(hall.history(NOW, heard)).toMatchObject({ lines: [{ text: 'hello' }], replaces: false });

    expect(hall.hear([from('na', 'an hour ago', NOW - 60 * 60_000)])).toBeNull();
    expect(hall.history(NOW, heard)).toMatchObject({
      lines: [{ text: 'an hour ago', relay: 'na' }, { text: 'hello' }, { text: 'dzień dobry' }],
      replaces: true,
    });
    expect(hall.ownLines(NOW).map(({ text }) => text)).toEqual(['dzień dobry']);
  });

  it('keeps the lines of the other relays over a restart, and takes none of them twice', () => {
    const hall = new Hall(null, () => undefined);
    const hello = { id: 'l1', from: 'Mei', flag: 'CN', text: 'hello', at: NOW - 3000, relay: 'ap' };
    hall.hear([hello]);
    hall.say('Ania', 'cześć', NOW - 2000);
    const record = parseHallRecord(JSON.parse(JSON.stringify(hall.record([], NOW))));
    const restored = new Hall(record, () => undefined);
    // The accounts server gives a relay that starts all it kept; two relays may give a line one id.
    expect(restored.hear([{ ...hello, at: NOW - 3007 }])).toEqual([]);
    expect(restored.hear([{ ...hello, text: 'hi', at: NOW - 1000, relay: 'na' }])).toHaveLength(1);
    expect(restored.history(NOW, null).lines).toEqual([
      { from: 'Mei', flag: 'CN', text: 'hello', at: NOW - 3000, relay: 'ap' },
      { from: 'Ania', text: 'cześć', at: NOW - 2000 },
      { from: 'Mei', flag: 'CN', text: 'hi', at: NOW - 1000, relay: 'na' },
    ]);
  });

  it('survives a restart through its record, the connected seen as of the record', () => {
    let changes = 0;
    const hall = new Hall(null, () => changes++);
    hall.say('Ania', 'hej', NOW - 5000, 'PL');
    hall.saw('Bartek', NOW - 4000);
    const record = parseHallRecord(JSON.parse(JSON.stringify(hall.record(['Ania'], NOW))));
    expect(changes).toBe(2);
    expect(record).toEqual({
      version: HALL_RECORD_VERSION,
      chat: [{ id: expect.any(String), from: 'Ania', flag: 'PL', text: 'hej', at: NOW - 5000 }],
      seen: [
        { nick: 'Bartek', at: NOW - 4000 },
        { nick: 'Ania', at: NOW },
      ],
    });
    const restored = new Hall(record, () => undefined);
    expect(restored.history(NOW, null).lines).toEqual([
      { from: 'Ania', flag: 'PL', text: 'hej', at: NOW - 5000 },
    ]);
    expect(restored.presence([], NOW).recent.map((player) => player.nick)).toEqual(['Ania', 'Bartek']);
  });

  it('reads only its own record version, and no line a client would refuse', () => {
    expect(() => parseHallRecord({ version: HALL_RECORD_VERSION + 1, chat: [], seen: [] })).toThrow(
      /version/,
    );
    expect(() =>
      parseHallRecord({
        version: HALL_RECORD_VERSION,
        chat: [{ id: 'l1', from: 'Ania', text: 'a\nb', at: 1 }],
        seen: [],
      }),
    ).toThrow(/chat\[0\]\.text/);
  });
});
