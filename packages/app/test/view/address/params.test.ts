import { describe, expect, it } from 'vitest';
import { diag } from '../../../src/diag/log.js';
import { entrySearch, menuSearch, weatherParam } from '../../../src/view/address/params.js';

describe('entrySearch', () => {
  it('records only the world and seat selection, dropping settings and diagnostic pins', () => {
    const current = new URLSearchParams(
      'map=twierdza&player=2&colors=1:3&tribe=2&computer=3&map-ai=4&idle=5&absent=6&difficulty=3:easy&seed=42&lang=pol&speed=3&fog=recon-fow&uiscale=2&postfx=off&debug=perf',
    );
    // The seed rides along: relaunching a save into a fresh world on the default seed would build a
    // different world from the one the save was taken in.
    expect(entrySearch(current)).toBe(
      '?map=twierdza&player=2&colors=1%3A3&tribe=2&computer=3&idle=5&absent=6&difficulty=3%3Aeasy&seed=42',
    );
  });

  it("keeps a sub-map selection beside its map, and leaves it out of a menu's search", () => {
    const current = new URLSearchParams('map=twierdza&subMap=s2&player=0&lang=pol');
    expect(entrySearch(current)).toBe('?map=twierdza&subMap=s2&player=0');
    expect(menuSearch(current)).toBe('?lang=pol');
  });

  it('keeps a scene selection and reports null when nothing selects a world or seat', () => {
    expect(entrySearch(new URLSearchParams('scene=sandbox&sound=off'))).toBe('?scene=sandbox');
    expect(entrySearch(new URLSearchParams('lang=pol&speed=3'))).toBeNull();
  });
});

describe('a match started from the editor', () => {
  it('neither saves its way back with the session nor carries it to the menu', () => {
    const current = new URLSearchParams(
      'map=twierdza&player=0&seed=4&lang=pol&editorReturn=twierdza%3Arules',
    );
    expect(entrySearch(current)).toBe('?map=twierdza&player=0&seed=4');
    expect(menuSearch(current)).toBe('?lang=pol');
  });
});

describe('menuSearch', () => {
  it('keeps the server overrides across a game, so the next menu reads the same sources', () => {
    expect(
      menuSearch(new URLSearchParams('map=twierdza&api=http://127.0.0.1:8790&site=http://127.0.0.1:4321')),
    ).toBe('?api=http%3A%2F%2F127.0.0.1%3A8790&site=http%3A%2F%2F127.0.0.1%3A4321');
  });
});

describe('weatherParam', () => {
  diag.setConsoleLevel('silent', 'url');
  const read = (search: string) => {
    const before = diag.entries().length;
    const weather = weatherParam(new URLSearchParams(search));
    return {
      weather,
      warnings: diag
        .entries()
        .slice(before)
        .filter((entry) => entry.channel === 'url').length,
    };
  };

  it('reads a kind with an optional percent, warning about nothing', () => {
    expect(read('weather=snow:50')).toEqual({ weather: { kind: 'snow', percent: 50 }, warnings: 0 });
    expect(read('')).toEqual({ weather: null, warnings: 0 });
  });

  it('keeps the map weather and warns once for an unknown kind or an unreadable percent', () => {
    expect(read('weather=hail')).toEqual({ weather: null, warnings: 1 });
    expect(read('weather=rain:lots')).toEqual({ weather: null, warnings: 1 });
  });
});
