import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type MapPort, serveMapPort } from '../../src/maps/port.js';
import { createDesktopMapStore } from '../../src/maps/store.js';
import { createDesktopVersionStore } from '../../src/maps/versions.js';

const encode = (text: string) => new TextEncoder().encode(text);

/** The shell's stores of a profile in `root`. */
const stores = (root: string) => ({
  maps: createDesktopMapStore(root),
  versions: createDesktopVersionStore(join(root, 'versions'), (path) => rm(path, { recursive: true })),
});

/** A port as the shell holds one, and the asking side of it. */
function portPair() {
  let serve: (event: { readonly data: unknown }) => void = () => undefined;
  const answers = new Map<number, (answer: Record<string, unknown>) => void>();
  let started = false;
  const port: MapPort = {
    on: (_event, listener) => {
      serve = listener;
    },
    postMessage: (message) => {
      const answer = message as Record<string, unknown>;
      answers.get(answer.id as number)?.(answer);
    },
    start: () => {
      started = true;
    },
  };
  let next = 0;
  return {
    port,
    started: () => started,
    post: (data: unknown) => serve({ data }),
    ask: (call: string, ...args: unknown[]) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const id = next++;
        answers.set(id, resolve);
        serve({ data: { id, call, args } });
      }),
  };
}

describe('the map store served on a port', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-map-port-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('commits a map and reads it back', async () => {
    const pair = portPair();
    serveMapPort(pair.port, stores(root));
    expect(pair.started()).toBe(true);
    const record = { mapId: 'lake', revision: randomUUID() };

    const committed = await pair.ask('commit', [], [{ record, files: [['.json', encode('terrain')]] }], {
      drop: [],
    });
    expect(committed).toEqual({ id: 0, value: 'committed' });
    expect((await pair.ask('list')).value).toEqual([record]);
    const read = (await pair.ask('readMap', 'lake')).value as { files: [string, Uint8Array][] };
    expect(read.files.map(([suffix, bytes]) => [suffix, new TextDecoder().decode(bytes)])).toEqual([
      ['.json', 'terrain'],
    ]);
    expect(new TextDecoder().decode((await pair.ask('readFile', 'lake', '.json')).value as Uint8Array)).toBe(
      'terrain',
    );
    expect((await pair.ask('readSource', 'user-none')).value).toBeNull();
  });

  it('answers a write against a revision the map has left as changed', async () => {
    const pair = portPair();
    serveMapPort(pair.port, stores(root));
    const record = { mapId: 'lake', revision: randomUUID() };
    await pair.ask('commit', [], [{ record, files: [['.json', encode('terrain')]] }], { drop: [] });

    const stale = await pair.ask(
      'commit',
      [],
      [
        {
          record: { mapId: 'lake', revision: randomUUID() },
          files: [['.script.json', encode('script')]],
          keep: { revision: randomUUID(), suffixes: ['.json'] },
        },
      ],
      { drop: [] },
    );
    expect(stale.value).toBe('changed');
    expect((await pair.ask('list')).value).toEqual([record]);
  });

  it('answers a refused argument and an unknown call with the error, and stays up', async () => {
    const pair = portPair();
    serveMapPort(pair.port, stores(root));

    expect(await pair.ask('readMap', '../escape')).toEqual({ id: 0, error: 'Invalid map id' });
    expect(await pair.ask('remove', 'lake')).toEqual({ id: 1, error: 'Unknown map store call' });
    expect(await pair.ask('toString')).toEqual({ id: 2, error: 'Unknown map store call' });
    expect((await pair.ask('list')).value).toEqual([]);
  });

  it('drops what is not a request', async () => {
    const pair = portPair();
    serveMapPort(pair.port, stores(root));
    pair.post(null);
    pair.post('list');
    pair.post({ call: 'list', args: [] });
    pair.post({ id: 'x', call: 'list', args: [] });
    pair.post({ id: 9, call: 'list' });
    expect((await pair.ask('list')).value).toEqual([]);
  });
});
