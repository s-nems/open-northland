import { constants, gunzipSync, gzipSync } from 'node:zlib';
import { type GameSession, NO_RULE_OVERRIDES, parseGameSession } from '@open-northland/lockstep';
import { describe, expect, it } from 'vitest';
import {
  MAX_PACKED_ROWS,
  MAX_RECORDED_OUTCOME_LENGTH,
  MAX_RECORDING_BYTES,
  MAX_RECORDING_TICK,
  type PlayerWireEnvelope,
  parseRecording,
  RECORDING_VERSION,
  type RecordedEntry,
  type RecordedSession,
  type Recording,
  type RecordingStart,
  RecordingWriter,
  recordedEndTick,
  SYNC_DOMAINS,
  type WireDigest,
} from '../../src/index.js';

/** What a relay writes of a game reads back as it was, whole or cut short; anything else is refused. */

const SESSION: GameSession = {
  world: { kind: 'map', mapId: 'magical-forest' },
  seed: 5,
  seats: [
    { player: 0, mode: 'human', color: 3 },
    { player: 1, mode: 'human', color: 4 },
    { player: 2, mode: 'computer', color: 5 },
  ],
  localSeat: 1,
  rules: NO_RULE_OVERRIDES,
  speed: 3,
};
const START: RecordingStart = {
  match: 'm1',
  startedAt: 1_764_239_000_000,
  session: SESSION,
  players: [
    { seat: 0, nick: 'Ania', flag: 'PL', account: 'account0' },
    { seat: 1, nick: 'Bartek', account: null },
  ],
  identity: { client: 'build', version: '1.2.3', content: 'a'.repeat(64), map: 'b'.repeat(64) },
};

function parseSession(value: unknown): RecordedSession {
  const { localSeat: _own, ...shared } = parseGameSession({ ...(value as object), localSeat: 'observer' });
  return shared;
}
const read = (text: string): Recording => parseRecording(text, parseSession);

const order = (player: number, kind = 'surrender'): PlayerWireEnvelope => ({
  v: 2,
  origin: 'player',
  player,
  command: { kind },
});
const AI_TAKES_SEAT = {
  v: 2,
  origin: 'admin',
  command: { kind: 'setAiControl', player: 1, enabled: true, computerEnabled: true, mapAiEnabled: true },
} as const;

/** A game as the relay saw it happen, line by line; the clock emits tick 13 before the end is known. */
function recordedLines(): string[] {
  const lines: string[] = [];
  const writer = new RecordingWriter((line) => lines.push(line), START);
  writer.chat({ from: 'Ania', flag: 'PL', text: 'glhf', at: 100, tick: null });
  writer.frame({ tick: 2, commands: [] });
  writer.frame({ tick: 3, commands: [{ envelope: order(0, 'moveUnits'), sequence: 0 }] });
  writer.pause({ paused: true, by: 'Bartek', at: 200, tick: 4 });
  writer.wait({ for: [{ nick: 'Bartek', reason: 'gone' }], at: 300, tick: 4 });
  writer.wait({ for: [], at: 400, tick: 4 });
  writer.frame({ tick: 9, commands: [{ envelope: AI_TAKES_SEAT, sequence: 0 }] });
  writer.frame({ tick: 13, commands: [{ envelope: order(0), sequence: 0 }] });
  writer.finish({ at: 500, tick: 12, hash: '0123abcd', outcome: { winner: 'account0' } });
  writer.chat({ from: 'Ania', text: 'gg', at: 600, tick: 14 });
  return lines;
}

describe('a recording', () => {
  it('reads back what the relay wrote, from the start of the game to its end', () => {
    const recording = read(recordedLines().join(''));
    const { localSeat: _localSeat, ...shared } = SESSION;
    expect(recording.header).toMatchObject({ ...START, session: shared });
    expect(recording.header.session).not.toHaveProperty('localSeat');
    expect(recording.entries).toEqual([
      { kind: 'chat', from: 'Ania', flag: 'PL', text: 'glhf', at: 100, tick: null },
      { kind: 'frame', tick: 3, commands: [{ envelope: order(0, 'moveUnits'), sequence: 0 }] },
      { kind: 'pause', paused: true, by: 'Bartek', at: 200, tick: 4 },
      { kind: 'wait', for: [{ nick: 'Bartek', reason: 'gone' }], at: 300, tick: 4 },
      { kind: 'wait', for: [], at: 400, tick: 4 },
      { kind: 'frame', tick: 9, commands: [{ envelope: AI_TAKES_SEAT, sequence: 0 }] },
      { kind: 'frame', tick: 13, commands: [{ envelope: order(0), sequence: 0 }] },
    ]);
    expect(recording.footer).toEqual({
      kind: 'footer',
      at: 500,
      tick: 12,
      hash: '0123abcd',
      outcome: { winner: 'account0' },
    });
    expect(recordedEndTick(recording)).toBe(12);
  });

  it('keeps what the relay saw of a disagreement, at the moment it saw it', () => {
    const digest = (word: number) =>
      Object.fromEntries(SYNC_DOMAINS.map((domain) => [domain, word])) as WireDigest;
    const now = { at: 200, tick: 9 };
    const evidence = [
      {
        kind: 'divergence',
        reference: { seat: 0, digest: digest(1) },
        other: { seat: 1, digest: digest(2) },
        of: 5,
        ...now,
      },
      { kind: 'copy', from: 0, to: 1, state: 'sent', of: 6, ...now },
      { kind: 'copy', from: 0, to: 1, state: 'run', of: 6, ...now },
      { kind: 'copy', from: 0, to: 1, state: 'run', fingerprint: 'c'.repeat(64), of: 6, ...now },
      { kind: 'report', seat: 1, hash: '0123abcd', winner: null, by: 'map', of: 7, ...now },
      { kind: 'fault', seat: 1, what: 'reportRefuted', of: 7, ...now },
    ] as const satisfies readonly RecordedEntry[];
    const lines: string[] = [];
    const writer = new RecordingWriter((line) => lines.push(line), START);
    for (const seen of evidence) writer.evidence(seen);
    expect(read(lines.join('')).entries).toEqual(evidence);
    const [header = '', divergence = ''] = lines;
    const short = { ...JSON.parse(divergence), other: { seat: 1, digest: {} } };
    expect(() => read(`${header}${JSON.stringify(short)}\n`)).toThrow(/divergence.other.digest/);
  });

  it('is good up to its last whole line when its relay stopped while writing', () => {
    const whole = recordedLines().slice(0, 4);
    // The relay's gzip stream ends without its trailer, in the middle of a line.
    const flushed = gzipSync([...whole, recordedLines()[5]?.slice(0, 20)].join(''), {
      finishFlush: constants.Z_SYNC_FLUSH,
    });
    const text = gunzipSync(flushed, { finishFlush: constants.Z_SYNC_FLUSH }).toString();
    const recording = read(text);
    expect(recording.entries.map(({ kind }) => kind)).toEqual(['chat', 'frame', 'pause']);
    expect(recording.footer).toBeNull();
    // The clock stood before tick 4 when the pause came.
    expect(recordedEndTick(recording)).toBe(3);
  });

  it('leaves out the orders its reader refuses, keeping their seat and tick', () => {
    const lines: string[] = [];
    const writer = new RecordingWriter((line) => lines.push(line), START);
    const mixed = [order(1, 'junk'), order(0), order(0, 'junk')];
    writer.frame({ tick: 3, commands: mixed.map((envelope, sequence) => ({ envelope, sequence })) });
    writer.frame({ tick: 5, commands: [{ envelope: order(1, 'junk'), sequence: 0 }] });
    const recording = parseRecording(
      lines.join(''),
      parseSession,
      ({ command }) => command.kind === 'surrender',
    );
    expect(recording.entries).toEqual([
      { kind: 'frame', tick: 3, commands: [{ envelope: order(0), sequence: 1 }] },
      { kind: 'frame', tick: 5, commands: [] },
    ]);
    expect(recording.refused).toEqual([
      { tick: 3, seat: 1 },
      { tick: 3, seat: 0 },
      { tick: 5, seat: 1 },
    ]);
    // The clock got there, whatever was sent.
    expect(recordedEndTick(recording)).toBe(5);
  });

  describe('of a long war', () => {
    /** An attack-move as the client sends it: the soldiers front to back, each with a place of its own. */
    const march = (soldiers: number): PlayerWireEnvelope => {
      const members = Array.from({ length: soldiers }, (_, i) => ({
        entity: 12_000 + ((i * 7919) % 30_011),
        x: 300 + (i % 22) + ((i * 5) % 3),
        y: 420 + 2 * Math.floor(i / 22),
      }));
      return {
        ...order(0),
        command: { kind: 'attackMoveUnitGroup', members, queued: true } as { kind: string },
      };
    };
    const linesOf = (...envelopes: readonly PlayerWireEnvelope[]): string[] => {
      const lines: string[] = [];
      const writer = new RecordingWriter((line) => lines.push(line), START);
      writer.frame({ tick: 3, commands: envelopes.map((envelope, sequence) => ({ envelope, sequence })) });
      return lines;
    };
    const readBack = (...envelopes: readonly PlayerWireEnvelope[]) => {
      const [frame] = read(linesOf(...envelopes).join('')).entries;
      return frame?.kind === 'frame' ? frame.commands.map(({ envelope }) => envelope) : [];
    };

    it('keeps an order to an army in a third of its size, and gives it back as it was', () => {
      const envelope = march(500);
      const [, line = ''] = linesOf(envelope);
      expect(line.length).toBeLessThan(JSON.stringify(envelope).length / 2.8);
      expect(JSON.stringify(readBack(envelope))).toBe(JSON.stringify([envelope]));
    });

    it('keeps whatever else a player sent, however it looks', () => {
      const rows = (row: unknown) => Array.from({ length: 5 }, () => row);
      const strange = [
        rows({ a: 1.5 }),
        rows({ a: 2 ** 60 }),
        rows({ a: 'x' }),
        rows({}),
        rows([1, 2]),
        rows(null),
        [...rows({ a: 1, b: 2 }), { b: 2, a: 1 }],
        [...rows({ a: 1 }), { a: 1, b: 2 }],
        rows(JSON.parse('{"__proto__":7,"10":1}')),
        { keys: ['a'], rows: [1, 2, 3] },
        null,
      ].map((members) => ({ ...order(1), command: { kind: 'noise', members, lists: rows({ a: -3 }) } }));
      for (const envelope of strange)
        expect(JSON.stringify(readBack(envelope))).toBe(JSON.stringify([envelope]));
    });

    it('takes no line whose lists do not fit its command', () => {
      const [header = '', line = ''] = linesOf(march(5));
      const { commands, ...frame } = JSON.parse(line);
      const [command] = commands;
      const { keys, rows } = command.lists.members;
      const refused = (lists: unknown, change: object = {}) => {
        const text = JSON.stringify({ ...frame, commands: [{ ...command, lists, ...change }] });
        expect(() => read(`${header}${text}\n`)).toThrow(/line 2: frame.commands/);
      };
      refused({ members: { keys, rows: rows.slice(1) } });
      refused({ members: { keys: [], rows } });
      refused({ members: { keys, rows: rows.map(String) } });
      refused({ members: { keys, rows: [...rows, 0.5, 0, 0] } });
      refused({ members: { keys: ['a'], rows: Array.from({ length: MAX_PACKED_ROWS + 1 }, () => 0) } });
      refused({ others: { keys, rows } });
      refused({ members: { keys, rows } }, { envelope: march(5) });
    });
  });

  it('refuses a file no relay wrote, saying on which line', () => {
    const lines = recordedLines();
    const [header = '', chat = '', frame = ''] = lines;
    const footer = lines.at(-1) ?? '';
    const edited = (line: string, change: Record<string, unknown>): string =>
      `${JSON.stringify({ ...JSON.parse(line), ...change })}\n`;
    const command = (envelope: unknown, sequence = 0) => ({ commands: [{ envelope, sequence }] });
    const refused: readonly (readonly [reason: RegExp, lines: readonly string[]])[] = [
      [/no whole header/, ['']],
      [/line 1: expected the header/, [frame]],
      [/unsupported recording version/, [edited(header, { version: RECORDING_VERSION + 1 })]],
      [/line 2: line.kind/, [header, header]],
      [/line 2: .*JSON/, [header, '{"kind":"frame"\n', footer]],
      [/line 2: .*JSON/, [header, '\n']],
      [/line.kind: expected one of/, [header, '{"kind":"note"}\n']],
      [/seat 2 is no person's/, [edited(header, { players: [{ seat: 2, nick: 'Ania', account: null }] })]],
      [
        /two players of one nick/,
        [edited(header, { players: [0, 1].map((seat) => ({ seat, nick: 'Ania', account: null })) })],
      ],
      [/session.seats must be an array/, [edited(header, { session: { ...SESSION, seats: 'all' } })]],
      [
        /setAiControl only/,
        [header, edited(frame, command({ v: 2, origin: 'admin', command: { kind: 'debugKill' } }))],
      ],
      [/player envelopes only/, [header, edited(frame, command({ ...order(0), origin: 'setup' }))]],
      [/sequence 1 out of order/, [header, edited(frame, command(order(0), 1))]],
      [/a second frame for 3/, [header, frame, frame]],
      [/3 is before the tick 9/, [header, edited(frame, { tick: 9 }), frame]],
      [/null is before the tick 3/, [header, frame, chat]],
      [/chat.text: expected one printable line/, [header, edited(chat, { text: 'a\u001b[2Jb' })]],
      [/past the last tick/, [header, edited(footer, { tick: MAX_RECORDING_TICK + 1 })]],
      [
        /footer.outcome: longer/,
        [header, edited(footer, { outcome: { note: 'x'.repeat(MAX_RECORDED_OUTCOME_LENGTH) } })],
      ],
      [/line 3: nothing may follow/, [header, footer, frame]],
    ];
    for (const [reason, text] of refused) expect(() => read(text.join('')), String(reason)).toThrow(reason);
    // Too long to look at: refused before a line of it is read.
    const endless = { length: MAX_RECORDING_BYTES + 1 } as string;
    expect(() => read(endless)).toThrow(/at most/);
  });
});
