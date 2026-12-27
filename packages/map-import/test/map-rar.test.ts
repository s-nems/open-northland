import type { MapFileSuffix } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { mapRarZip } from '../src/map-rar.js';
import { type MapZipRead, type MapZipRefusal, mapZip, readMapZip } from '../src/map-zip.js';
import { encodeRar4, type RarEntry, type RarOptions } from './support/rar.js';
import { unrarWasm } from './support/unrar.js';

const MAP = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const OTHER = '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f';
const MIB = 1024 * 1024;
/** `MAP`'s meta document, `{}`, packed by RAR 7.11 in the 5.0 format. */
const RAR5 =
  'UmFyIRoHAQAzkrXlCgEFBgAFAQGAgAB3HvYuTgIDDYIABIIApIMCQ7+mo4AAAS4zZjJhMWIwYy05ZDhlLTRmN2EtOGI2Yy01ZDRl' +
  'M2YyYTFiMGMubWV0YS5qc29uDAYDBHJvb3QEcm9vdHt9HXdWUQMFBAA=';
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const FILES = new Map<MapFileSuffix, Uint8Array>([
  ['.meta.json', text('{"header":{"document":"meta"}}')],
  ['.texts.json', text('{"texts":{"t1":{"pol":"Łódź"}}}')],
  ['.asset-0123456789abcdef.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
]);
const META: RarEntry = { path: `${MAP}.meta.json`, bytes: text('{}') };
const HUGE_NOTE: RarEntry = { path: 'readme.bin', bytes: text('x'), declaredSize: 1024 * MIB };

const packed = (folder = ''): Uint8Array =>
  encodeRar4([...FILES].map(([suffix, bytes]) => ({ path: `${folder}${MAP}${suffix}`, bytes })));

/** The map of `rar` as the library reads it from the zip made of it. */
async function read(rar: Uint8Array): Promise<MapZipRead> {
  const made = await mapRarZip(rar, unrarWasm());
  return made.ok ? readMapZip(made.zip) : made;
}

describe('a map packed into a RAR', () => {
  it('reads as the map’s own zip does, at the root or in a folder', async () => {
    const own = await readMapZip(mapZip(MAP, FILES));
    expect(own.ok).toBe(true);
    expect(await read(packed())).toEqual(own);
    expect(await read(packed('Dolina/'))).toEqual(own);
  });

  it('reads the 5.0 format', async () => {
    const rar = await read(Uint8Array.from(atob(RAR5), (char) => char.charCodeAt(0)));
    expect(rar.ok && [rar.mapId, [...rar.texts]]).toEqual([MAP, [['.meta.json', '{}']]]);
  });

  it.each<[MapZipRefusal, string, readonly RarEntry[], RarOptions?]>([
    ['noMap', 'no meta document', [{ path: 'notes.txt', bytes: text('x') }]],
    ['severalMaps', 'two meta documents', [META, { ...META, path: `${OTHER}.meta.json` }]],
    ['locked', 'a password', [{ ...META, passworded: true }]],
    ['locked', 'a later packing', [{ ...META, laterPacking: true }]],
    [
      'overfull',
      'documents past their cap',
      [META, { path: `${MAP}.terrain.json`, bytes: text('x'), declaredSize: 129 * MIB }],
    ],
    ['overfull', 'a solid stream past the caps', [HUGE_NOTE, META], { solid: true }],
    ['damaged', 'a size its bytes do not have', [{ ...META, declaredSize: 1 }]],
    [
      'damaged',
      'a folder named as a file of the map',
      [
        { ...META, bytes: new Uint8Array(), directory: true },
        META,
        { path: `${MAP}.editor.json`, bytes: text('{}') },
      ],
    ],
    ['damaged', 'one part of a split archive', [META], { volume: true }],
    ['badName', 'a step out', [META, { path: '../evil.txt', bytes: text('x') }]],
    [
      'sameName',
      'names equal but for case',
      [META, { path: 'Notes.txt', bytes: text('x') }, { path: 'NOTES.TXT', bytes: text('y') }],
    ],
  ])('is refused as %s for %s', async (refusal, _why, entries, options) => {
    expect(await read(encodeRar4(entries, options))).toEqual({ ok: false, refusal });
  });

  it('ignores a file beside the map whatever its size, where the decoder skips it unpacked', async () => {
    expect((await read(encodeRar4([HUGE_NOTE, META]))).ok).toBe(true);
  });

  it('is damaged when a byte of a file differs, or when cut short or followed by other bytes', async () => {
    const rar = packed();
    const flipped = rar.slice();
    const at = rar.length >> 1;
    flipped[at] = (flipped[at] ?? 0) ^ 1;
    // The end block alone is missing: every file of the map is still whole.
    const cut = rar.subarray(0, rar.length - 7);
    for (const bytes of [flipped, cut, new Uint8Array([...rar, 0])])
      expect(await read(bytes)).toEqual({ ok: false, refusal: 'damaged' });
  });
});
