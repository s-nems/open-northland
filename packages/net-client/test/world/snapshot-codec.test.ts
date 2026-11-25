import { gzipSync } from 'node:zlib';
import { base64ToBytes, bytesToBase64 } from '@open-northland/data';
import { decodeSnapshot, encodeSnapshot } from '@open-northland/net-client';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { exportSaveGame, Simulation, serializeSaveGame } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../sim/test/fixtures/content.js';

const WARM_UP_TICKS = 30;

describe('snapshot codec', () => {
  it('rejects invalid UTF-8 instead of silently changing save strings', async () => {
    const save = exportSaveGame(new Simulation({ seed: 11, content: testContent() }), {
      mapId: 'utf8-marker',
    });
    const bytes = Buffer.from(serializeSaveGame(save));
    bytes[bytes.indexOf('utf8-marker')] = 0xff;
    await expect(decodeSnapshot(bytesToBase64(gzipSync(bytes)))).rejects.toThrow();
  });

  it('rejects compressed snapshots before inflation exceeds the decoded byte budget', async () => {
    const save = exportSaveGame(new Simulation({ seed: 11, content: testContent() }));
    const wire = await encodeSnapshot(save);
    await expect(decodeSnapshot(wire, 32)).rejects.toThrow('snapshot inflates past 32 bytes');
    const size = new TextEncoder().encode(serializeSaveGame(save)).byteLength;
    expect(await decodeSnapshot(wire, size)).toEqual(save);
  });

  it('round-trips a save through gzip and base64 byte for byte', async () => {
    const sim = new Simulation({ seed: 11, content: testContent() });
    for (let i = 0; i < WARM_UP_TICKS; i++) sim.step();
    const save = exportSaveGame(sim, { mapId: 'fixture' });
    const wire = await encodeSnapshot(save);
    expect(wire).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(base64ToBytes(wire).length).toBeLessThan(MAX_BLOB_BYTES);
    const back = await decodeSnapshot(wire);
    expect(serializeSaveGame(back)).toBe(serializeSaveGame(save));
    expect(back.header.mapId).toBe('fixture');
  });
});
