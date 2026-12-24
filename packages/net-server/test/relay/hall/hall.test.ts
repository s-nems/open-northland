import { MAX_HALL_CHAT_LINES } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { HALL_CHAT_KEPT_MS, Hall } from '../../../src/relay/hall/hall.js';
import { HALL_RECORD_VERSION, parseHallRecord } from '../../../src/relay/hall/record.js';

const NOW = Date.UTC(2026, 9, 25, 12);

describe('hall', () => {
  it('catches a listener up on the lines said since it last heard, wholly once some are gone', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('by-Ania', 'Ania', 'heard', NOW);
    const heard = hall.said;
    for (let i = 0; i < 3; i++) hall.say('by-Bartek', 'Bartek', `${i}`, NOW);
    expect(hall.history(NOW, heard)).toEqual({
      kind: 'hallChatHistory',
      lines: ['0', '1', '2'].map((text) => ({ from: 'Bartek', text, at: NOW })),
      replaces: false,
    });
    for (let i = 0; i < MAX_HALL_CHAT_LINES; i++) hall.say('by-Celina', 'Celina', `${i}`, NOW);
    expect(hall.history(NOW, heard)).toMatchObject({
      replaces: true,
      lines: { length: MAX_HALL_CHAT_LINES },
    });
  });

  it('keeps the newest chat lines within their age, oldest first', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('by-Ania', 'Ania', 'stara', NOW - HALL_CHAT_KEPT_MS);
    for (let i = 0; i <= MAX_HALL_CHAT_LINES; i++) hall.say('by-Bartek', 'Bartek', `${i}`, NOW - 1000 + i);
    const { lines } = hall.history(NOW, null);
    expect(lines).toHaveLength(MAX_HALL_CHAT_LINES);
    expect(lines[0]?.text).toBe('1');
    expect(lines.at(-1)?.text).toBe(String(MAX_HALL_CHAT_LINES));
    expect(new Hall(null, () => undefined).history(NOW, null).lines).toEqual([]);
  });

  it('puts lines of another relay after its own, and older ones where they belong', () => {
    const hall = new Hall(null, () => undefined);
    hall.say('by-Ania', 'Ania', 'dzień dobry', NOW);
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
    hall.say('by-Ania', 'Ania', 'cześć', NOW - 2000);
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
    hall.say('by-Ania', 'Ania', 'hej', NOW - 5000, 'PL');
    hall.saw({ by: 'by-Bartek', nick: 'Bartek' }, NOW - 4000);
    const record = parseHallRecord(
      JSON.parse(JSON.stringify(hall.record([{ by: 'by-Ania', nick: 'Ania' }], NOW))),
    );
    expect(changes).toBe(2);
    expect(record).toEqual({
      version: HALL_RECORD_VERSION,
      chat: [
        { id: expect.any(String), from: 'Ania', flag: 'PL', text: 'hej', at: NOW - 5000, by: 'by-Ania' },
      ],
      seen: [
        { nick: 'Bartek', at: NOW - 4000, by: 'by-Bartek' },
        { nick: 'Ania', at: NOW, by: 'by-Ania' },
      ],
    });
    const restored = new Hall(record, () => undefined);
    expect(restored.history(NOW, null).lines).toEqual([
      { from: 'Ania', flag: 'PL', text: 'hej', at: NOW - 5000 },
    ]);
    expect(restored.presence([], NOW).recent.map((player) => player.nick)).toEqual(['Ania', 'Bartek']);
  });

  describe('and accounts', () => {
    const recents = (hall: Hall) => hall.presence([], NOW).recent.map(({ nick }) => nick);
    const speakers = (hall: Hall) => hall.history(NOW, null).lines.map(({ from }) => from);
    const restarted = (hall: Hall) =>
      new Hall(parseHallRecord(JSON.parse(JSON.stringify(hall.record([], NOW)))), () => undefined);

    /** Ania, who said a line before she proved her account and one after, and a stranger of the same nick. */
    const talk = () => {
      const hall = new Hall(null, () => undefined);
      hall.say('by-stranger', 'Ania', 'a mere nick', NOW - 9000);
      hall.say('by-ania', 'ania', 'early', NOW - 8000, 'PL');
      hall.saw({ by: 'by-ania', nick: 'Ania' }, NOW - 7000);
      const claimed = hall.prove('by-ania', 'account-1', 'Ania');
      hall.say('by-ania', 'Ania', 'late', NOW - 6000, 'PL');
      hall.say('by-ania', 'Smok', 'another nick', NOW - 5000);
      return { hall, claimed };
    };

    it('tells the other relays whose line it was once the speaker proves an account', () => {
      const { hall, claimed } = talk();
      expect(claimed).toEqual([
        {
          id: expect.any(String),
          from: 'ania',
          flag: 'PL',
          text: 'early',
          at: NOW - 8000,
          account: 'account-1',
        },
      ]);
      expect(hall.ownLines(NOW).map(({ account }) => account)).toEqual([
        undefined,
        'account-1',
        'account-1',
        undefined,
      ]);
      expect(hall.accounts()).toEqual(['account-1']);
    });

    it('gives what an account said and when it was seen its name of today, and leaves mere nicks alone', () => {
      const { hall } = talk();
      expect(hall.learn([{ account: 'account-1', name: 'Ania' }])).toEqual({
        chat: false,
        players: new Map(),
      });
      const { chat, players } = hall.learn([{ account: 'account-1', name: 'Zosia' }]);
      expect(chat).toBe(true);
      expect(players.get('by-ania')).toEqual({ was: 'Ania', name: 'Zosia' });
      expect(speakers(hall)).toEqual(['Ania', 'Zosia', 'Zosia', 'Smok']);
      expect(recents(hall)).toEqual(['Zosia']);
      // Seen in a ranked room, which calls a player by the account.
      hall.saw({ by: 'by-ania', nick: null }, NOW);
      expect(recents(hall)).toEqual(['Zosia']);
    });

    it('loses the name of a deleted account, in its record too, also when it was away meanwhile', () => {
      const hall = restarted(talk().hall);
      hall.saw({ by: 'by-stranger', nick: 'Ania' }, NOW - 1000);
      expect(hall.learn([{ account: 'account-1', name: null }]).chat).toBe(true);
      expect(hall.history(NOW, null).lines).toEqual([
        { from: 'Ania', text: 'a mere nick', at: NOW - 9000 },
        { from: null, text: 'early', at: NOW - 8000 },
        { from: null, text: 'late', at: NOW - 6000 },
        { from: 'Smok', text: 'another nick', at: NOW - 5000 },
      ]);
      // The player is still there, under the nick that was the account's name.
      const { chat, seen } = hall.record([{ by: 'by-ania', nick: 'Ania' }], NOW);
      expect(chat[1]).toEqual({ id: expect.any(String), from: null, text: 'early', at: NOW - 8000 });
      expect(seen).toEqual([{ nick: 'Ania', at: NOW - 1000, by: 'by-stranger' }]);
      expect(hall.accounts()).toEqual([]);
      expect(speakers(restarted(hall))).toEqual(['Ania', null, null, 'Smok']);
    });

    it('hears a line of another relay again once it goes by another name', () => {
      const hall = new Hall(null, () => undefined);
      const line = { id: 'l1', from: 'Mei', text: 'hello', at: NOW, relay: 'ap' };
      hall.hear([line]);
      expect(hall.hear([{ ...line, account: 'account-2', at: NOW + 5 }])).toEqual([]);
      expect(hall.accounts()).toEqual(['account-2']);
      expect(hall.hear([{ ...line, from: null }])).toBeNull();
      expect(hall.history(NOW, null).lines).toEqual([{ from: null, text: 'hello', at: NOW, relay: 'ap' }]);
    });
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
