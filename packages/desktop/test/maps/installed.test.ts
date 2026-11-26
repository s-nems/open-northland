import { describe, expect, it } from 'vitest';
import { MAX_INSTALLED_MAP_FILE_BYTES, parseInstalledMapFileWrite } from '../../src/maps/installed.js';

const BYTES = new TextEncoder().encode('{}');

describe('installed map writes from the renderer', () => {
  it('accepts a plain map id, a known sidecar and non-empty bytes', () => {
    expect(parseInstalledMapFileWrite('cn-zatoka_2', '.script.json', BYTES)).toEqual({
      mapId: 'cn-zatoka_2',
      suffix: '.script.json',
      bytes: BYTES,
    });
  });

  it('accepts a picture or recording named by its asset id, and no other name or type', () => {
    expect(parseInstalledMapFileWrite('island', '.asset-0123456789abcdef.ogg', BYTES).suffix).toBe(
      '.asset-0123456789abcdef.ogg',
    );
    expect(parseInstalledMapFileWrite('island', '.asset-0123456789abcdef.png', BYTES).suffix).toBe(
      '.asset-0123456789abcdef.png',
    );
    expect(() => parseInstalledMapFileWrite('island', '.asset-../0001.ogg', BYTES)).toThrow(/suffix/);
    expect(() => parseInstalledMapFileWrite('island', '.asset-0123456789abcdef.wav', BYTES)).toThrow(
      /suffix/,
    );
    expect(() => parseInstalledMapFileWrite('island', '.png', BYTES)).toThrow(/suffix/);
  });

  it("accepts a sub-map's four documents and no meta document of its own", () => {
    expect(parseInstalledMapFileWrite('island', '.sub-s1.script.json', BYTES).suffix).toBe(
      '.sub-s1.script.json',
    );
    expect(() => parseInstalledMapFileWrite('island', '.sub-s1.meta.json', BYTES)).toThrow(/suffix/);
    expect(() => parseInstalledMapFileWrite('island', '.sub-../s1.json', BYTES)).toThrow(/suffix/);
  });

  it.each([
    ['a path in the id', '../escape', '.json', BYTES, /map id/],
    ['a separator in the id', 'a/b', '.json', BYTES, /map id/],
    ['an over-long id', 'x'.repeat(129), '.json', BYTES, /map id/],
    ['a non-string id', 7, '.json', BYTES, /map id/],
    ['an unknown suffix', 'zatoka', '.exe', BYTES, /suffix/],
    ['a suffix with a path', 'zatoka', '/../x.json', BYTES, /suffix/],
    ['bytes that are not bytes', 'zatoka', '.json', '{}', /bytes/],
    ['an empty file', 'zatoka', '.json', new Uint8Array(0), /bytes/],
    ['an oversized file', 'zatoka', '.json', new Uint8Array(MAX_INSTALLED_MAP_FILE_BYTES + 1), /size limit/],
  ])('refuses %s', (_name, mapId, suffix, bytes, error) => {
    expect(() => parseInstalledMapFileWrite(mapId, suffix, bytes)).toThrow(error);
  });
});
