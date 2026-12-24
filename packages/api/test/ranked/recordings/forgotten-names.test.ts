import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from '../../support/ranked-fixture.js';
import { gzipped, type RankedServer, recordingOf, startRankedServer } from '../../support/ranked-server.js';

const ORDER = {
  tick: 2,
  commands: [
    { envelope: { v: 2, origin: 'player' as const, player: 0, command: { kind: 'move' } }, sequence: 0 },
  ],
};
const END = { at: 9, tick: 3, hash: '0123abcd', outcome: { reason: 'map' } };

describe('the words of deleted accounts in stored recordings', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  const stored = async (id: string): Promise<{ bytes: Buffer; text: string }> => {
    const bytes = await readFile(join(server.dir, 'recordings', `${id}.jsonl.gz`));
    return { bytes, text: gunzipSync(bytes).toString() };
  };
  const written = (id: string): string =>
    recordingOf(
      id,
      [
        { seat: 0, nick: 'Ann', flag: 'PL', account: ann },
        { seat: 1, nick: 'Bea', flag: 'DE', account: bea },
      ],
      (writer) => {
        writer.chat({ from: 'Ann', flag: 'PL', text: 'words of hers', at: 1, tick: null });
        writer.chat({ from: 'Bea', flag: 'DE', text: 'and of his', at: 2, tick: null });
        writer.frame(ORDER);
        writer.wait({ for: [{ nick: 'Ann', reason: 'gone' }], at: 3, tick: 3 });
        writer.pause({ paused: true, by: 'Ann', at: 4, tick: 3 });
        writer.finish(END);
      },
    );
  const play = async (id: string, review: boolean) => {
    await server.eu.start(id, ann, bea);
    await server.eu.result(id, { winner: ann, review });
    await server.eu.recording(id, gzipped(written(id)));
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

  it('wait for the night, and a recording that does not read keeps none of the others back', async () => {
    for (const id of ['a', 'b']) await play(id, false);
    await writeFile(join(server.dir, 'recordings', 'a.jsonl.gz'), 'no gzip');
    server.accounts.erase(ann);
    server.pass(30 * DAY_MS + 12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('b')).text).toContain('words of hers');
    server.pass(12 * HOUR_MS);
    await nightIn(0);
    expect((await stored('b')).text).not.toContain('words of hers');
  });
});
