import { describe, expect, it } from 'vitest';
import { backTarget, MAIN_NAV, mainNavFor, moveFocus } from '../../../src/entries/main-menu/model.js';

describe('backTarget', () => {
  it('returns one level: lobby to map select, every other sub-screen to main', () => {
    expect(backTarget('lobby')).toBe('newGame');
    expect(backTarget('newGame')).toBe('main');
    expect(backTarget('load')).toBe('main');
    expect(backTarget('settings')).toBe('main');
    expect(backTarget('credits')).toBe('main');
    expect(backTarget('catalogue')).toBe('main');
    expect(backTarget('knowledge')).toBe('main');
  });
});

describe('MAIN_NAV', () => {
  it('offers the exit only in the desktop shell, since a page cannot close its browser tab', () => {
    expect(mainNavFor(false, false).map((item) => item.id)).toContain('exit');
    expect(mainNavFor(true, false).map((item) => item.id)).not.toContain('exit');
  });
});

describe('moveFocus', () => {
  it('wraps at both ends', () => {
    expect(moveFocus(MAIN_NAV, MAIN_NAV.length - 1, 1)).toBe(0);
    expect(moveFocus(MAIN_NAV, 0, -1)).toBe(MAIN_NAV.length - 1);
  });
});
