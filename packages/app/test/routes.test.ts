import type { RouteId } from '@open-northland/client-shell/page/route';
import { describe, expect, it } from 'vitest';
import { routeFor } from '../src/routes.js';

/**
 * The URL dispatch decision alone. Awaiting the `load()` thunks would work but costs roughly ten
 * seconds of Vitest transform, and `tsc --build` already proves each specifier resolves to a module
 * whose export fits `EntryRunner`. Neither proves an id names the module it claims, which is what the
 * manual boot pass over each URL mode covers.
 */

const idFor = (search: string): RouteId => routeFor(new URLSearchParams(search)).id;

describe('routeFor', () => {
  it('sends a URL with no mode flag to the menu', () => {
    expect(idFor('')).toBe('menu');
    expect(idFor('?locale=pol')).toBe('menu');
  });

  it('resolves overlapping flags by table order', () => {
    expect(idFor('?shot&map=alpha')).toBe('shot');
    expect(idFor('?scene=battle&anim')).toBe('scene');
    expect(idFor('?icons&map=alpha')).toBe('icons');
    expect(idFor('?editor=alpha&map=beta')).toBe('editor');
  });

  it("opens a relay as the menu's server where the address names a menu screen", () => {
    expect(idFor('?relay=ws://relay.test&room=new')).toBe('relay');
    expect(idFor('?menu=multiplayer&relay=ws://relay.test')).toBe('menu');
  });
});
