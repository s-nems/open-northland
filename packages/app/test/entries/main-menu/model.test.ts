import { describe, expect, it } from 'vitest';
import { backTarget, type MenuDevice, mainNavFor } from '../../../src/entries/main-menu/model.js';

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

describe('mainNavFor', () => {
  const DESKTOP: MenuDevice = { browser: false, touchOnly: false, fullscreenControllable: false };
  const ids = (device: MenuDevice): readonly string[] => {
    const { play, more, foot } = mainNavFor(device);
    return [...play, ...more, ...foot].map((item) => item.id);
  };

  it('offers the exit only in the desktop shell and fullscreen only where a page may ask for it', () => {
    expect(ids(DESKTOP)).toContain('exit');
    expect(ids(DESKTOP)).not.toContain('fullscreen');
    const browser = { ...DESKTOP, browser: true, fullscreenControllable: true };
    expect(ids(browser)).not.toContain('exit');
    expect(ids(browser)).toContain('fullscreen');
  });

  it('keeps the editor from a device without a mouse', () => {
    expect(ids(DESKTOP)).toContain('editor');
    expect(ids({ ...DESKTOP, touchOnly: true })).not.toContain('editor');
  });
});
