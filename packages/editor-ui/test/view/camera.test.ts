// @vitest-environment jsdom
import { terrainWorldBounds } from '@open-northland/render';
import { MAP_EDGE_MARGIN, MAP_TOP_MARGIN } from '@open-northland/world-view/camera/index';
import { describe, expect, it } from 'vitest';
import { createMapCamera, zoomKeyOf } from '../../src/view/camera.js';

/** The answer for a keydown dispatched at `target`, so the event carries it as a browser's does. */
function keyAt(target: EventTarget, init: KeyboardEventInit): ReturnType<typeof zoomKeyOf> | undefined {
  let answer: ReturnType<typeof zoomKeyOf> | undefined;
  const listen = (event: Event): void => {
    answer = zoomKeyOf(event as KeyboardEvent);
  };
  target.addEventListener('keydown', listen, { once: true });
  target.dispatchEvent(new KeyboardEvent('keydown', init));
  return answer;
}

describe('zoomKeyOf', () => {
  it('reads Ctrl or Cmd with plus, its unshifted key, the keypad plus, minus and 0, and nothing else', () => {
    const page = document.body;
    expect(keyAt(page, { ctrlKey: true, key: '+' })).toBe(1);
    expect(keyAt(page, { metaKey: true, key: '=' })).toBe(1);
    expect(keyAt(page, { ctrlKey: true, key: 'Add', code: 'NumpadAdd' })).toBe(1);
    expect(keyAt(page, { ctrlKey: true, key: '-' })).toBe(-1);
    expect(keyAt(page, { metaKey: true, key: '0' })).toBe('actualSize');
    expect(keyAt(page, { key: '+' })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, altKey: true, key: '+' })).toBeNull();
  });

  it('leaves the zoom keys to a text field', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(field, { ctrlKey: true, key: '+', bubbles: true })).toBeNull();
  });
});

describe('createMapCamera', () => {
  const VIEW_W = 800;
  const VIEW_H = 600;
  const TERRAIN = { width: 240, height: 190 };

  it('lets each map edge reach the middle of the uncovered view, clear of the minimap', () => {
    const canvas = document.createElement('canvas');
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    const app = {
      screen: { width: VIEW_W, height: VIEW_H },
      renderer: { resolution: 1 },
    } as unknown as Parameters<typeof createMapCamera>[1];
    const camera = createMapCamera(
      canvas,
      app,
      new URLSearchParams(),
      TERRAIN as Parameters<typeof createMapCamera>[3],
      new AbortController().signal,
    );
    const insets = { top: 60, right: 420, bottom: 50, left: 20 };
    camera.setViewInsets(insets);
    const bounds = terrainWorldBounds(TERRAIN.width, TERRAIN.height);
    const midX = insets.left + (VIEW_W - insets.right - insets.left) / 2;
    const midY = insets.top + (VIEW_H - insets.bottom - insets.top) / 2;

    camera.jumpTo({ offsetX: -1e6, offsetY: -1e6, scale: 1 });
    const eastSouth = camera.camera();
    const eastSouthScale = eastSouth.scale ?? 1;
    expect((bounds.minX + bounds.width) * eastSouthScale + eastSouth.offsetX).toBeCloseTo(
      midX - MAP_EDGE_MARGIN * eastSouthScale,
    );
    expect((bounds.minY + bounds.height) * eastSouthScale + eastSouth.offsetY).toBeCloseTo(
      midY - MAP_EDGE_MARGIN * eastSouthScale,
    );

    camera.jumpTo({ offsetX: 1e6, offsetY: 1e6, scale: 1 });
    const westNorth = camera.camera();
    const westNorthScale = westNorth.scale ?? 1;
    expect(bounds.minX * westNorthScale + westNorth.offsetX).toBeCloseTo(
      midX + MAP_EDGE_MARGIN * westNorthScale,
    );
    expect(bounds.minY * westNorthScale + westNorth.offsetY).toBeCloseTo(
      midY + MAP_TOP_MARGIN * westNorthScale,
    );
  });
});
