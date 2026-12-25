import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { type RecordingWriter, SYNC_DOMAINS, type WireDigest } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from '../../support/ranked-fixture.js';
import { gzipped, type RankedServer, recordingOf, startRankedServer } from '../../support/ranked-server.js';

const ORDER = {
  tick: 2,
  commands: [
    { envelope: { v: 2, origin: 'player' as const, player: 0, command: { kind: 'move' } }, sequence: 0 },
  ],
};
const DIGEST = Object.fromEntries(SYNC_DOMAINS.map((domain) => [domain, 1])) as WireDigest;
const END = { at: 9, tick: 3, hash: '0123abcd', outcome: { reason: 'map' } };

describe('the words of deleted accounts in stored recordings', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  const stored = async (id: string): Promise<{ bytes: Buffer; text: string }> => {
    const bytes = await readFile(join(server.dir, 'recordings', `${id}.jsonl.gz`));
    return { bytes, text: gunzipSync(bytes).toString() };
  };
  const recorded = (id: string, play: (writer: RecordingWriter) => void): string =>
    recordingOf(
      id,
      [
        { seat: 0, nick: 'Ann', flag: 'PL', account: ann },
        { seat: 1, nick: 'Bea', flag: 'DE', account: bea },
      ],
      play,
    );
  const written = (id: string): string =>
    recorded(id, (writer) => {
      writer.chat({ from: 'Ann', flag: 'PL', text: 'words of hers', at: 1, tick: null });
      writer.chat({ from: 'Bea', flag: 'DE', text: 'and of his', at: 2, tick: null });
      writer.frame(ORDER);
      writer.wait({ for: [{ nick: 'Ann', reason: 'gone' }], at: 3, tick: 3 });
      writer.pause({ paused: true, by: 'Ann', at: 4, tick: 3 });
      const seen = { of: 2, at: 5, tick: 3 };
      const [reference, other] = [
        { seat: 0, digest: DIGEST },
        { seat: 1, digest: DIGEST },
      ] as const;
      writer.evidence({ kind: 'divergence', reference, other, ...seen });
      writer.evidence({ kind: 'copy', from: 0, to: 1, state: 'sent', ...seen });
      writer.evidence({ kind: 'report', seat: 1, hash: '0123abcd', winner: 1, by: 'map', ...seen });
      writer.evidence({ kind: 'fault', seat: 1, what: 'reportRefuted', ...seen });
      writer.finish(END);
    });
  const play = async (id: string, review: boolean, recording: Buffer = gzipped(written(id))) => {
    await server.eu.start(id, ann, bea);
    await server.eu.result(id, { winner: ann, review });
    await server.eu.recording(id, recording);
  };
  /** The next look of the server that falls into the night `days` from now. */
  const nightIn = async (days: number) => {
    server.pass(days * DAY_MS);
    await server.service.sweep();
    await server.service.quiet.idle();
  };
  beforeEach(async () => {
    server = await startRankedServer();
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    bea = server.join('Bea');
    server.pass(HOUR_MS);
  });
  afterEach(() => server.close());

  it('go 30 days after the deletion and leave all else as it was', async () => {
    await play('m', false);
    server.accounts.erase(ann);
    await nightIn(29);
    expect((await stored('m')).text).toBe(written('m'));
    await nightIn(1);
    const { bytes, text } = await stored('m');
    expect(text.split('\n').filter((line) => !line.includes('"kind":"header"'))).toEqual(
      written('m')
        .replaceAll('"Ann"', '"?1"')
        .split('\n')
        .filter((line) => !line.includes('"kind":"header"') && !line.includes('words of hers')),
    );
    expect(JSON.parse(text.split('\n')[0] ?? '').players).toEqual([
      { seat: 0, nick: '?1', account: ann },
      { seat: 1, nick: 'Bea', flag: 'DE', account: bea },
    ]);
    // What the server says of the file goes with it.
    expect(server.ranked.matches.byId('m')?.recording).toEqual({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
    });
  });

  it('go wherever they stand among the pieces of a long recording', async () => {
    const frames = 20_000;
    const every = 97;
    const text = recorded('m', (writer) => {
      for (let tick = 1; tick <= frames; tick += 1) {
        writer.frame({ ...ORDER, tick });
        if (tick % every !== 0) continue;
        writer.chat({ from: 'Ann', text: `łąka ${tick}`, at: tick, tick });
        writer.chat({ from: 'Bea', text: `śnieg ${tick}`, at: tick, tick });
      }
      writer.finish({ ...END, tick: frames });
    });
    await play('m', false, gzipped(text));
    server.accounts.erase(ann);
    await nightIn(30);
    const [, ...lines] = (await stored('m')).text.split('\n');
    const [, ...before] = text.split('\n');
    expect(lines).toEqual(before.filter((line) => !line.includes('łąka')));
  });

  it('go from a recording cut short with its relay, which keeps all else up to where it ends', async () => {
    const text = written('m');
    const cut = gzipped(text.slice(0, text.indexOf('and of his') + 2));
    // Without the last bytes of the gzip, as a relay that died leaves it.
    await play('m', false, cut.subarray(0, cut.length - 8));
    server.accounts.erase(ann);
    await nightIn(30);
    const lines = (await stored('m')).text.trimEnd().split('\n');
    expect(lines.map((line) => JSON.parse(line).kind)).toEqual(['header']);
  });

  it('go later for the opponent who deletes the account later', async () => {
    await play('m', false);
    server.accounts.erase(ann);
    server.pass(10 * DAY_MS);
    server.accounts.erase(bea);
    await nightIn(20);
    expect((await stored('m')).text).toContain('and of his');
    await nightIn(10);
    const { text } = await stored('m');
    expect(text).not.toMatch(/Ann|Bea|words|his/);
    expect(text).toContain(JSON.stringify(ORDER.commands));
  });

  it('stay while the match is in review, whose evidence they are', async () => {
    await play('m', true);
    server.accounts.erase(ann);
    await nightIn(40);
    expect((await stored('m')).text).toBe(written('m'));
    server.ranked.matches.void('m');
    await nightIn(1);
    expect((await stored('m')).text).not.toContain('words of hers');
  });

  it('wait for the night, and keep none of the others back when one file cannot be written', async () => {
    for (const id of ['a', 'b']) await play(id, false);
    server.accounts.erase(ann);
    server.pass(30 * DAY_MS + 12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('b')).text).toContain('words of hers');
    const blocked = join(server.dir, 'recordings', '.tmp', 'a.jsonl.gz.new');
    await mkdir(join(blocked, 'in the way'), { recursive: true });
    server.pass(12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('b')).text).not.toContain('words of hers');
    // Nothing is wrong with the recording itself, so it stays for another try.
    expect((await stored('a')).text).toBe(written('a'));
    expect(server.ranked.matches.byId('a')?.recording).not.toBeNull();
  });

  it('go the next night from a recording the disk held back', async () => {
    await play('m', false);
    server.accounts.erase(ann);
    const blocked = join(server.dir, 'recordings', '.tmp', 'm.jsonl.gz.new');
    await mkdir(join(blocked, 'in the way'), { recursive: true });
    await nightIn(30);
    await rm(blocked, { recursive: true });
    // The rest of the night leaves the disk alone.
    await nightIn(0);
    expect((await stored('m')).text).toBe(written('m'));
    server.pass(12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('m')).text).toBe(written('m'));
    server.pass(12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('m')).text).not.toContain('words of hers');
  });

  it.each<[string, (text: string) => Uint8Array]>([
    ['no gzip', (text) => Buffer.from(text)],
    ['a damaged line', (text) => gzipped(text.replace('"kind":"chat","from"', '"kind":"chat" "from"'))],
    ['no header', (text) => gzipped(text.slice(text.indexOf('\n') + 1))],
    ['the header of another match', (text) => gzipped(text.replace('"match":"m"', '"match":"n"'))],
    [
      'a line that may name a player in a way nobody here knows',
      (text) => gzipped(`${text}{"kind":"whisper","from":"Bea","text":"psst"}\n`),
    ],
  ])('go with the whole recording when it does not read: %s', async (_, damaged) => {
    await play('m', false);
    const file = join(server.dir, 'recordings', 'm.jsonl.gz');
    await writeFile(file, damaged(written('m')));
    server.accounts.erase(ann);
    await nightIn(30);
    await expect(readFile(file)).rejects.toThrow(/ENOENT/);
    expect(server.ranked.matches.byId('m')).toMatchObject({ state: 'settled', recording: null });
    const told = server.logged.filter(({ event }) => /recording dropped/.test(event));
    expect(told).toMatchObject([{ fields: { match: 'm' } }]);
    expect(JSON.stringify(told)).not.toMatch(/Ann|words/);
  });

  it('are off the books with a recording whose file is gone', async () => {
    await play('m', false);
    await rm(join(server.dir, 'recordings', 'm.jsonl.gz'));
    server.accounts.erase(ann);
    await nightIn(30);
    expect(server.ranked.matches.byId('m')?.recording).toBeNull();
  });
});
