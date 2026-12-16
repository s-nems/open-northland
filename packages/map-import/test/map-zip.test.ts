import { MAX_EDITOR_DOCUMENT_BYTES, type MapFileSuffix } from '@open-northland/map-format';
import { unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_MAP_ZIP_BYTES,
  MAX_MAP_ZIP_ENTRIES,
  type MapZipRefusal,
  mapZip,
  pickedFolderZip,
  readMapZip,
  readMapZipMeta,
} from '../src/map-zip.js';
import { deflated, encodeZip } from './support/zip.js';

const MAP = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const OTHER = '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f';
const PICTURE_ID = '0123456789abcdef';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const MIB = 1024 * 1024;
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** A map's files as a store holds them: its documents, a sub-map's terrain and a picture. */
function mapFiles(): Map<MapFileSuffix, Uint8Array> {
  return new Map<MapFileSuffix, Uint8Array>([
    ['.meta.json', text('{"header":{"document":"meta"}}')],
    ['.terrain.json', text('{"header":{"document":"terrain"},"lanes":"AAAA"}')],
    ['.script.json', text('{"header":{"document":"script"}}')],
    ['.texts.json', text('{"texts":{"t1":{"pol":"Łódź"}}}')],
    ['.briefing.json', text('{"pages":[]}')],
    ['.sub-s1.terrain.json', text('{"header":{"document":"terrain","subMap":"s1"}}')],
    [`.asset-${PICTURE_ID}.png`, PNG],
  ]);
}

async function refusal(bytes: Uint8Array): Promise<MapZipRefusal | 'read'> {
  const read = await readMapZip(bytes);
  return read.ok ? 'read' : read.refusal;
}

/** `zip` with the compression method of every entry set to `method` in both of its headers. */
function withMethod(zip: Uint8Array, method: number): Uint8Array {
  const out = zip.slice();
  const view = new DataView(out.buffer);
  for (let at = 0; at + 4 <= out.length; at++) {
    const signature = view.getUint32(at, true);
    if (signature === 0x04034b50) view.setUint16(at + 8, method, true);
    if (signature === 0x02014b50) view.setUint16(at + 10, method, true);
  }
  return out;
}

const meta = { path: `${MAP}.meta.json`, content: deflated(text('{}')) };

describe('a map zip', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('reads back every file of the map byte for byte, its documents as text', async () => {
    const files = mapFiles();
    const read = await readMapZip(mapZip(MAP, files));
    if (!read.ok) throw new Error(`refused: ${read.refusal}`);
    expect(read.mapId).toBe(MAP);
    const encoder = new TextEncoder();
    const back = new Map<MapFileSuffix, Uint8Array>([
      ...[...read.texts].map(([suffix, value]) => [suffix, encoder.encode(value)] as const),
      ...[...read.assets].map(([id, file]) => [`.asset-${id}.png` as MapFileSuffix, file.bytes] as const),
    ]);
    expect(back).toEqual(files);
    expect(read.assets.get(PICTURE_ID)?.type).toBe('image/png');
  });

  it('holds the map alone and gives the same bytes at any time, in any zone and any order of files', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'));
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    const first = mapZip(MAP, mapFiles());
    vi.setSystemTime(new Date('2031-03-01T23:59:00Z'));
    vi.stubEnv('TZ', 'America/Los_Angeles');
    const second = mapZip(MAP, new Map([...mapFiles()].reverse()));
    expect(second).toEqual(first);
    expect(Object.keys(unzipSync(first))).toEqual(
      [...mapFiles().keys()].map((suffix) => `${MAP}${suffix}`).sort(),
    );
  });

  it('is refused unread when it is larger than the largest map’s zip', async () => {
    expect(await refusal(new Uint8Array(MAX_MAP_ZIP_BYTES + 1))).toBe('tooLarge');
  });

  it('is no map when it is no zip, an empty zip, or a zip without a meta document', async () => {
    expect(await refusal(PNG)).toBe('noMap');
    expect(await refusal(text('Rar!\u001a\u0007\u0000 an original archive'))).toBe('noMap');
    expect(await refusal(zipSync({}))).toBe('noMap');
    expect(await refusal(zipSync({ [`${MAP}.terrain.json`]: text('{}') }))).toBe('noMap');
    // A zip inside the zip is never opened.
    expect(await refusal(zipSync({ 'map.zip': mapZip(MAP, mapFiles()) }))).toBe('noMap');
  });

  it('is damaged when cut short, with bytes after its end or a comment cut off, or not UTF-8 in a document', async () => {
    const zip = mapZip(MAP, mapFiles());
    expect(await refusal(zip.subarray(0, zip.length - 10))).toBe('damaged');
    expect(await refusal(new Uint8Array([...zip, 1, 2, 3]))).toBe('damaged');
    // An end record that names a comment the file does not hold.
    const commented = zip.slice();
    new DataView(commented.buffer).setUint16(commented.length - 2, 5, true);
    expect(await refusal(commented)).toBe('damaged');
    expect(await refusal(zipSync({ [`${MAP}.meta.json`]: new Uint8Array([0xc3, 0x28]) }))).toBe('damaged');
  });

  it('is damaged when a picture’s stored bytes do not give the checksum the zip lists', async () => {
    const zip = mapZip(MAP, mapFiles());
    const name = new TextEncoder().encode(`${MAP}.asset-${PICTURE_ID}.png`);
    // The picture is stored as it is: its first byte follows its local header and its name.
    const header = zip.findIndex((_, at) => name.every((byte, offset) => zip[at + offset] === byte));
    const flipped = zip.slice();
    const at = header + name.length;
    flipped[at] = (flipped[at] ?? 0) ^ 1;
    expect(await refusal(flipped)).toBe('damaged');
  });

  it('is damaged when an entry holds more than it declares, before inflating past the declaration', async () => {
    const bomb = deflated(new Uint8Array(8 * MIB));
    expect(
      await refusal(encodeZip([meta, { path: `${MAP}.terrain.json`, content: bomb, declaredSize: 16 }])),
    ).toBe('damaged');
  });

  it("leaves the editor's document out unread past its cap, and counts it with no document", async () => {
    const editorAt = (bytes: number) => ({
      path: `${MAP}.editor.json`,
      content: deflated(new Uint8Array(1)),
      declaredSize: bytes,
    });
    const over = await readMapZip(encodeZip([meta, editorAt(MAX_EDITOR_DOCUMENT_BYTES + 1)]));
    expect(over.ok && over.texts.has('.editor.json')).toBe(false);
    expect(over.ok).toBe(true);
    // With the editor's document counted among them, these documents would pass their cap.
    const documents = 63 * MIB;
    const full = encodeZip([
      meta,
      { path: `${MAP}.terrain.json`, content: deflated(new Uint8Array(1)), declaredSize: documents },
      editorAt(MAX_EDITOR_DOCUMENT_BYTES),
    ]);
    expect(await refusal(full)).not.toBe('overfull');
  });

  it('is overfull before inflating when its entries declare more than a map holds', async () => {
    const zeros = deflated(new Uint8Array(1));
    const documents = (129 * MIB) / 2;
    expect(
      await refusal(
        encodeZip([
          meta,
          { path: `${MAP}.terrain.json`, content: zeros, declaredSize: documents },
          { path: `${MAP}.script.json`, content: zeros, declaredSize: documents },
        ]),
      ),
    ).toBe('overfull');
    const picture = (id: number) => `${MAP}.asset-${String(id).padStart(16, '0')}.png`;
    expect(
      await refusal(encodeZip([meta, { path: picture(0), content: zeros, declaredSize: 3 * MIB }])),
    ).toBe('overfull');
    const pictures = Array.from({ length: 13 }, (_, id) => ({
      path: picture(id),
      content: zeros,
      declaredSize: 2 * MIB,
    }));
    expect(await refusal(encodeZip([meta, ...pictures]))).toBe('overfull');
    const many = Array.from({ length: MAX_MAP_ZIP_ENTRIES }, (_, at) => ({
      path: `note-${at}.txt`,
      content: zeros,
    }));
    expect(await refusal(encodeZip([meta, ...many]))).toBe('overfull');
  });

  it('is locked when an entry of the map is encrypted or packed by a method the game does not read', async () => {
    expect(await refusal(encodeZip([{ ...meta, encrypted: true }]))).toBe('locked');
    const bzip2 = 12;
    expect(await refusal(withMethod(zipSync({ [`${MAP}.meta.json`]: text('{}') }), bzip2))).toBe('locked');
  });

  it('refuses a name with a control character, from the root or a drive, a step out, or a link', async () => {
    const named = (path: string) => encodeZip([meta, { path, content: deflated(text('x')) }]);
    for (const path of [
      '../evil.txt',
      '/etc/passwd',
      'C:\\evil.txt',
      'a\u0000.txt',
      'bell\u0007.txt',
      'next\u0085line.txt',
    ])
      expect(await refusal(named(path)), path).toBe('badName');
    expect(await refusal(encodeZip([{ ...meta, symlink: true }]))).toBe('badName');
  });

  it('refuses two entries that name one file once case and Unicode forms are folded', async () => {
    const same = (a: string, b: string) =>
      encodeZip([meta, { path: a, content: deflated(text('x')) }, { path: b, content: deflated(text('y')) }]);
    expect(await refusal(same('Notes.txt', 'NOTES.TXT'))).toBe('sameName');
    // Names outside ASCII carry the UTF-8 flag, as fflate writes them.
    const unicode = zipSync({
      [`${MAP}.meta.json`]: text('{}'),
      'caf\u00e9.txt': text('x'),
      'cafe\u0301.txt': text('y'),
    });
    expect(await refusal(unicode)).toBe('sameName');
    expect(await refusal(same(`${MAP}.terrain.json`, `${MAP}.terrain.json`))).toBe('sameName');
  });

  it('refuses the meta documents of two maps, and ignores another map’s other files', async () => {
    const two = zipSync({ [`${MAP}.meta.json`]: text('{}'), [`${OTHER}.meta.json`]: text('{}') });
    expect(await refusal(two)).toBe('severalMaps');
    const stray = await readMapZip(
      zipSync({ [`${MAP}.meta.json`]: text('{}'), [`${OTHER}.terrain.json`]: text('{}') }),
    );
    expect(stray.ok && [...stray.texts.keys()]).toEqual(['.meta.json']);
  });

  it('reads a map zipped with its folder, and takes one at the root over those in folders', async () => {
    const inFolder = (folder: string, map = MAP) =>
      new Map([...mapFiles()].map(([suffix, bytes]) => [`${folder}/${map}${suffix}`, bytes] as const));
    const wrapped = await readMapZip(pickedFolderZip(inFolder('Dolina')));
    const plain = await readMapZip(mapZip(MAP, mapFiles()));
    expect(wrapped).toEqual(plain);
    expect(await readMapZipMeta(pickedFolderZip(inFolder('Dolina')))).toEqual(
      await readMapZipMeta(mapZip(MAP, mapFiles())),
    );
    const older = { [`old/${OTHER}.meta.json`]: text('{}'), [`old/${MAP}.script.json`]: text('old') };
    const both = await readMapZip(zipSync({ ...older, [`${MAP}.meta.json`]: text('{}') }));
    expect(both.ok && [both.mapId, [...both.texts.keys()]]).toEqual([MAP, ['.meta.json']]);
    const two = new Map([...inFolder('a'), ...inFolder('b', OTHER)]);
    expect(await refusal(pickedFolderZip(two))).toBe('severalMaps');
  });

  it('ignores folders and files beside the map, never inflating them', async () => {
    const zip = encodeZip([
      meta,
      { path: '__MACOSX/', content: deflated(new Uint8Array(0)) },
      { path: `__MACOSX/._${MAP}.meta.json`, content: deflated(text('fork')) },
      // Declared far over every cap, so inflating it would refuse the zip.
      { path: 'readme.txt', content: deflated(text('hello')), declaredSize: 200 * MIB },
    ]);
    const read = await readMapZip(zip);
    expect(read.ok && [...read.texts.keys()]).toEqual(['.meta.json']);
  });
});
