import {
  editorEntry,
  editorReturnEntry,
  NEW_MAP_PARAMS,
} from '@open-northland/client-shell/address/editor-address';
import { describe, expect, it } from 'vitest';
import {
  addressedStage,
  addressedSubMap,
  cameBack,
  newMapSearch,
  opensRestored,
  readNewMapRequest,
  restoredSearch,
  restoredVersion,
  savedAddress,
  withoutAsking,
  withSubMap,
} from '../src/address.js';
import { DEFAULT_GROUND, NEW_MAP_GROUNDS } from '../src/first-screen/request.js';

const paramsOf = (search: string): URLSearchParams => new URLSearchParams(search.slice(1));
const SAVED_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

describe("the editor's address of a sub-map", () => {
  it('names the sub-map shown and drops it for the main map', () => {
    const href = 'http://127.0.0.1:5194/?editor=dolina&stage=rules';
    const named = withSubMap(href, 's4');
    const held = ['s1', 's4'] as const;
    expect(addressedSubMap(named.searchParams, held)).toEqual({ subMap: 's4', missing: false });
    expect(addressedSubMap(withSubMap(named.href, null).searchParams, held)).toEqual({
      subMap: null,
      missing: false,
    });
    expect(addressedSubMap(paramsOf(editorEntry('dolina', 'terrain', 's1')), held).subMap).toBe('s1');
  });

  it('opens the main map for a sub-map the map does not hold, and says so', () => {
    for (const forged of ['s9', '', '../s1', 'S1', 's1 ', 'main'])
      expect(addressedSubMap(new URLSearchParams({ submap: forged }), ['s1']), forged).toEqual({
        subMap: null,
        missing: true,
      });
  });
});

describe('the way back from a match', () => {
  it('opens the editor once told it came back, which a reload is not', () => {
    const entry = editorReturnEntry({ mapId: 'dolina', stage: 'rules', subMap: null });
    expect(cameBack(paramsOf(entry))).toBe(true);
    expect(addressedStage(paramsOf(entry))).toBe('rules');
    expect(cameBack(withoutAsking(`http://127.0.0.1:5194/${entry}`).searchParams)).toBe(false);
  });
});

describe('the address of a map a restore just wrote', () => {
  it('names the version put back and the one kept before it, once', () => {
    const restored = { version: 'Dolina 4.0.zip', before: 'Auto/2026-12-03 14-05 before restore.zip' };
    const entry = restoredSearch(SAVED_ID, restored, new URLSearchParams({ lang: 'pl' }));
    expect(restoredVersion(paramsOf(entry))).toEqual(restored);
    const reloaded = withoutAsking(`http://127.0.0.1:5194/${entry}`).searchParams;
    expect(Object.fromEntries(reloaded)).toEqual({ lang: 'pl', editor: SAVED_ID });
    // A file read in the map's place restored no version.
    const replaced = paramsOf(restoredSearch(SAVED_ID, null, new URLSearchParams()));
    expect([opensRestored(replaced), restoredVersion(replaced)]).toEqual([true, null]);
  });
});

const read = (search: string) => readNewMapRequest(new URLSearchParams(search), NEW_MAP_GROUNDS);

describe('the address of a new map', () => {
  it("takes the saved map's own id once the library holds it, without what asked for a new map", () => {
    const asked = newMapSearch(
      { kind: 'skirmish', size: { width: 150, height: 150 }, ground: DEFAULT_GROUND, name: 'Wyspa' },
      new URLSearchParams({ lang: 'pl' }),
    );
    const saved = savedAddress(`http://127.0.0.1/${asked}`, SAVED_ID);
    expect(saved.search).toBe(`?lang=pl&editor=${SAVED_ID}`);
  });

  it('reads back what „Nowa mapa” asked for, beside the parameters it carries', () => {
    const request = {
      kind: 'scenario',
      size: { width: 120, height: 900 },
      ground: 'sand 2x2',
      name: 'Wyspa & ląd',
    } as const;
    const search = newMapSearch(request, new URLSearchParams({ lang: 'pl' }));
    const params = new URLSearchParams(search);
    expect([params.get('editor'), params.get('lang')]).toEqual(['', 'pl']);
    expect(readNewMapRequest(params, NEW_MAP_GROUNDS)).toEqual(request);
    const optional: readonly string[] = [NEW_MAP_PARAMS.name, NEW_MAP_PARAMS.picture];
    expect(
      Object.values(NEW_MAP_PARAMS).every((param) => optional.includes(param) || params.has(param)),
    ).toBe(true);
  });

  it('names a picture’s ground by a token the page holds, and refuses one it no longer holds', () => {
    const picture = { size: { width: 61, height: 70 }, names: ['sand 2x2'], cells: new Uint8Array(61 * 70) };
    const request = {
      kind: 'skirmish',
      size: picture.size,
      ground: DEFAULT_GROUND,
      name: 'Wyspa',
      picture,
    } as const;
    const params = new URLSearchParams(newMapSearch(request, new URLSearchParams()));
    expect([params.has(NEW_MAP_PARAMS.width), params.has(NEW_MAP_PARAMS.picture)]).toEqual([false, true]);
    expect(readNewMapRequest(params, NEW_MAP_GROUNDS)).toEqual(request);
    expect(read('new=skirmish&picture=forged')).toEqual({ refused: 'picture' });
    // A later picture takes the page's one place: the earlier address is refused, not read as the later.
    newMapSearch(request, new URLSearchParams());
    expect(readNewMapRequest(params, NEW_MAP_GROUNDS)).toEqual({ refused: 'picture' });
  });

  it('refuses a forged kind, side or ground without throwing, and cuts a long name', () => {
    expect(read('new=campaign')).toEqual({ refused: 'kind' });
    expect(read('new=skirmish&width=1501')).toEqual({ refused: 'side', why: 'tooLarge' });
    expect(read('new=skirmish&height=59')).toEqual({ refused: 'side', why: 'tooSmall' });
    expect(read('new=skirmish&width=2e2')).toEqual({ refused: 'side', why: 'notWhole' });
    expect(read('new=skirmish&ground=mountain+3x3')).toEqual({ refused: 'ground' });
    // Controls, direction marks and invisible joiners leave the name, as its field takes typing.
    const hidden = read('new=scenario&name=%00%01%1B%E2%80%AEa%E2%80%8Bb%0A');
    expect(hidden !== null && 'name' in hidden ? hidden.name : null).toBe('ab');
    const long = read(`new=scenario&name=${'x'.repeat(300)}`);
    expect(long !== null && 'name' in long ? long.name.length : null).toBe(40);
  });
});
