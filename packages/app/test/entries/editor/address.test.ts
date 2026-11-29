import { STAGES } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import {
  addressedStage,
  addressedSubMap,
  asksToPlay,
  cameBack,
  newMapSearch,
  OPENING_STAGE,
  openingSearch,
  readNewMapRequest,
  savedAddress,
  withoutAsking,
  withStage,
  withSubMap,
} from '../../../src/entries/editor/address.js';
import {
  DEFAULT_GROUND,
  DEFAULT_SIDE,
  NEW_MAP_GROUNDS,
} from '../../../src/entries/editor/first-screen/request.js';
import {
  editorEntry,
  editorReturnEntry,
  editorReturnOf,
  NEW_MAP_PARAMS,
  REFUSALS_STAGE,
  withEditorReturn,
} from '../../../src/view/editor-address.js';

const paramsOf = (search: string): URLSearchParams => new URLSearchParams(search.slice(1));
const SAVED_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';

describe('addressedStage', () => {
  it('opens the stage the address names, the opening stage for none or one the editor lacks', () => {
    for (const stage of STAGES) expect(addressedStage(paramsOf(editorEntry('walhalla', stage)))).toBe(stage);
    expect(addressedStage(paramsOf(editorEntry('walhalla')))).toBe(OPENING_STAGE);
    expect(addressedStage(paramsOf(editorEntry('walhalla', 'constructor')))).toBe(OPENING_STAGE);
  });

  it("opens a draft on the stage the game's side names for its reasons", () => {
    expect(addressedStage(paramsOf(editorEntry('walhalla', REFUSALS_STAGE)))).toBe('check');
  });
});

describe('withStage', () => {
  it('names the open stage and keeps the rest of the address', () => {
    const url = withStage('http://127.0.0.1:5194/?lang=pol&editor=walhalla&stage=terrain', 'rules');
    expect(url.search).toBe('?lang=pol&editor=walhalla&stage=rules');
  });
});

describe('the question about the match start', () => {
  it("is asked by a library card's address and is gone from the address once asked", () => {
    const search = openingSearch('dolina', true, new URLSearchParams('lang=pol'));
    expect(asksToPlay(paramsOf(search))).toBe(true);
    expect(asksToPlay(paramsOf(openingSearch('dolina', false, new URLSearchParams())))).toBe(false);
    const asked = withoutAsking(`http://127.0.0.1:5194/${search}&fix=seat-0&returned=`);
    expect(asked.search).toBe('?lang=pol&editor=dolina');
  });
});

describe('the way back to a stage', () => {
  it("carries every stage of the editor and the sub-map shown through a match's address", () => {
    for (const stage of STAGES) {
      for (const subMap of [null, 's3']) {
        const back = { mapId: 'walhalla', stage, subMap };
        expect(editorReturnOf(withEditorReturn(new URLSearchParams('map=walhalla'), back))).toEqual(back);
      }
    }
  });

  it('opens the sub-map the way back names, and passes over a forged one', () => {
    const entry = editorReturnEntry({ mapId: 'dolina', stage: 'rules', subMap: 's2' });
    expect(addressedSubMap(paramsOf(entry), ['s1', 's2'])).toEqual({ subMap: 's2', missing: false });
    // A sub-map deleted since the match started opens the main map, which says so.
    expect(addressedSubMap(paramsOf(entry), ['s1'])).toEqual({ subMap: null, missing: true });
    const forged = (raw: string) => editorReturnOf(new URLSearchParams({ editorReturn: raw }));
    for (const raw of ['dolina:rules:s01', 'dolina:rules:x1', 'dolina:rules:s1:s2', 'dolina:rules:'])
      expect(forged(raw)).toBeNull();
    expect(forged('dolina:rules')).toEqual({ mapId: 'dolina', stage: 'rules', subMap: null });
    // The format numbers sub-maps from 0 as it does every id.
    expect(forged('dolina:rules:s0')).toEqual({ mapId: 'dolina', stage: 'rules', subMap: 's0' });
  });
});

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

  it('asks for no new map without `new`, and takes the defaults for a missing side or ground', () => {
    expect(read('editor=')).toBeNull();
    expect(read('new=skirmish')).toEqual({
      kind: 'skirmish',
      size: { width: DEFAULT_SIDE, height: DEFAULT_SIDE },
      ground: DEFAULT_GROUND,
      name: '',
    });
  });

  it('refuses a forged kind, side or ground without throwing, and cuts a long name', () => {
    expect(read('new=campaign')).toEqual({ refused: 'kind' });
    expect(read('new=skirmish&width=1001')).toEqual({ refused: 'side', why: 'tooLarge' });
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
