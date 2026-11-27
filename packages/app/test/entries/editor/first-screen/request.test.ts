import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GROUND,
  DEFAULT_SIDE,
  NEW_MAP_GROUNDS,
  NEW_MAP_PARAMS,
  newMapSearch,
  readNewMapRequest,
} from '../../../../src/entries/editor/first-screen/request.js';

const read = (search: string) => readNewMapRequest(new URLSearchParams(search), NEW_MAP_GROUNDS);

describe('the address of a new map', () => {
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
    expect(NEW_MAP_PARAMS.every((param) => param === 'name' || params.has(param))).toBe(true);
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
