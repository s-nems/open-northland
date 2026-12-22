import { afterEach, expect, it, vi } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createSelectionCursor } from '../../../src/view/unit-controls/selection-cursor.js';

afterEach(() => vi.unstubAllGlobals());

it('waits for drawn targets and refreshes a paused view when its camera or pointer claims change', () => {
  const attributes = new Map<string, string>();
  const properties = new Map<string, string>();
  const canvas = Object.assign(new EventTarget(), {
    getAttribute: (key: string) => attributes.get(key) ?? null,
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    removeAttribute: (key: string) => attributes.delete(key),
    style: {
      setProperty: (key: string, value: string) => properties.set(key, value),
      removeProperty: (key: string) => properties.delete(key),
    },
  });
  vi.stubGlobal('window', new EventTarget());
  const camera = { offsetX: 0, offsetY: 0, scale: 1 };
  let blocked = false;
  let drawnTarget = true;
  const hasSelectableAt = vi.fn(() => drawnTarget);
  const cursor = createSelectionCursor({
    canvas: canvas as unknown as HTMLCanvasElement,
    camera: () => camera,
    viewerVersion: () => 0,
    blocked: () => blocked,
    toWorld: (x, y) => ({ x, y }),
    hasSelectableAt,
  });
  const snapshot = snapshotOf([]);
  try {
    canvas.dispatchEvent(
      Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 20, clientY: 30 }),
    );
    expect(hasSelectableAt).not.toHaveBeenCalled();
    cursor.update(snapshot);
    expect(canvas.getAttribute('data-cursor-hover')).toBe('select');
    cursor.update(snapshot);
    expect(hasSelectableAt).toHaveBeenCalledTimes(1);

    camera.offsetX = 20;
    drawnTarget = false;
    cursor.update(snapshot);
    expect(canvas.getAttribute('data-cursor-hover')).toBeNull();
    expect(properties.has('--world-cursor-hover')).toBe(false);

    blocked = true;
    cursor.update(snapshot);
    drawnTarget = true;
    blocked = false;
    cursor.update(snapshot);
    expect(canvas.getAttribute('data-cursor-hover')).toBe('select');
    canvas.dispatchEvent(new Event('pointerleave'));
    expect(canvas.getAttribute('data-cursor-hover')).toBeNull();
  } finally {
    cursor.dispose();
  }
});
