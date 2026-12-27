import { afterEach, describe, expect, it, vi } from 'vitest';
import { cursorHotspot } from '../../src/cursors/hotspots.js';
import { CURSOR_SIZES, CURSOR_STATES, CURSOR_THEMES } from '../../src/cursors/model.js';
import { placementPointer } from '../../src/cursors/placement.js';
import { cursorCss, cursorImage } from '../../src/cursors/theme.js';
import { parseStoredSettings } from '../../src/settings/store.js';

afterEach(() => vi.unstubAllGlobals());

describe('cursor preferences', () => {
  it('starts with small cold steel and rejects corrupt or unavailable choices', () => {
    expect(parseStoredSettings(null)).toMatchObject({ cursorTheme: 'steel', cursorSize: 28 });
    expect(parseStoredSettings('{"cursorTheme":"wood","cursorSize":128}')).toMatchObject({
      cursorTheme: 'steel',
      cursorSize: 28,
    });
    for (const cursorTheme of CURSOR_THEMES) {
      expect(parseStoredSettings(JSON.stringify({ cursorTheme, cursorSize: 32 }))).toMatchObject({
        cursorTheme,
        cursorSize: 32,
      });
    }
  });
});

describe('cursor deliveries', () => {
  it('resolves every selected family, state, size and pixel density with an in-bounds hotspot', () => {
    for (const theme of CURSOR_THEMES) {
      if (theme === 'system') continue;
      for (const size of CURSOR_SIZES) {
        for (const state of CURSOR_STATES) {
          expect(cursorImage(theme, state, size)).toContain('.png');
          expect(cursorImage(theme, state, size, 2)).toContain('@2x');
          for (const axis of cursorHotspot(theme, state, size)) {
            expect(axis).toBeGreaterThanOrEqual(0);
            expect(axis).toBeLessThan(size);
          }
        }
        // The picture that takes over under a held button must not move the point.
        for (const state of ['pressed', 'select'] as const)
          expect(cursorHotspot(theme, state, size)).toEqual(cursorHotspot(theme, 'normal', size));
      }
    }
    expect(cursorCss('iron', 'text', 28, true)).toMatch(/image-set\(.+ 1x,.+ 2x\).+, text$/);
    expect(cursorCss('iron', 'pointer', 24, false)).toMatch(/^url\(.+\) \d+ \d+, pointer$/);
  });
});

it('uses the placement verdict without mistaking a partly accepted wall for a blocked order', () => {
  expect(placementPointer(false, null)).toBeNull();
  expect(placementPointer(true, null)).toBe('not-allowed');
  expect(
    placementPointer(true, { kind: 'building', col: 1, row: 2, buildingType: 3, look: 1, refused: true }),
  ).toBe('not-allowed');
  expect(placementPointer(true, { kind: 'gate', col: 1, row: 2, gfxIndex: 0, ok: false })).toBe(
    'not-allowed',
  );
  expect(
    placementPointer(true, {
      kind: 'line',
      anchored: true,
      nodes: [
        { col: 1, row: 1, state: 'open' },
        { col: 2, row: 1, state: 'blocked' },
      ],
    }),
  ).toBe('build');
  expect(
    placementPointer(true, { kind: 'line', anchored: false, nodes: [{ col: 1, row: 1, state: 'blocked' }] }),
  ).toBe('not-allowed');
});
