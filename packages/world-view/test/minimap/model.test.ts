import {
  FOG_EXPLORED_ALPHA,
  FOG_UNEXPLORED_ALPHA,
  terrainWorldBounds,
  tileToScreen,
} from '@open-northland/render';
import { FOG_MODE, FOG_STATE, fogViewOfMask } from '@open-northland/sim';
import { centralRegion, centralWindowBox, centralWindowOrigin } from '@open-northland/ui/layout/regions';
import { describe, expect, it } from 'vitest';
import { cameraCenteredOnWorld } from '../../src/camera/index.js';
import {
  FOG_UNEXPLORED_TINT,
  fillFogMask,
  minimapLayout,
  minimapToWorld,
  pointOverMinimap,
  pointOverMinimapHole,
  refillChangedFogCells,
  stampDot,
  viewportRectOnMinimap,
  worldToMinimap,
  zoomMinimapLayout,
} from '../../src/minimap/model.js';

const UISCALE = 1.4;

describe('minimapLayout', () => {
  const bounds = terrainWorldBounds(256, 256);

  it('keeps collapsed geometry finite when the window cannot fit the HUD', () => {
    const layout = minimapLayout(bounds, 100, 2, 'l', 30);
    expect(layout.panel.w).toBe(layout.panel.h);
    expect(layout.panel.y).toBeGreaterThanOrEqual(0);
    expect(layout.panel.y + layout.panel.h).toBeLessThanOrEqual(100);
    expect(layout.scaleX).toBe(0);
    expect(layout.scaleY).toBe(0);
    const world = minimapToWorld(layout, bounds, 0, 0);
    expect(Number.isFinite(world.x) && Number.isFinite(world.y)).toBe(true);
  });
});

describe('world↔minimap projection', () => {
  const bounds = terrainWorldBounds(64, 64);
  const layout = minimapLayout(bounds, 800, UISCALE);

  it('round-trips a world point through the minimap and back', () => {
    const before = tileToScreen(17, 42);
    const minimap = worldToMinimap(layout, bounds, before.x, before.y);
    const after = minimapToWorld(layout, bounds, minimap.x, minimap.y);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('maps the world corners onto the map picture corners', () => {
    const topLeft = worldToMinimap(layout, bounds, bounds.minX, bounds.minY);
    expect(topLeft.x).toBeCloseTo(layout.map.x);
    expect(topLeft.y).toBeCloseTo(layout.map.y);
    const bottomRight = worldToMinimap(
      layout,
      bounds,
      bounds.minX + bounds.width,
      bounds.minY + bounds.height,
    );
    expect(bottomRight.x).toBeCloseTo(layout.map.x + layout.map.w);
    expect(bottomRight.y).toBeCloseTo(layout.map.y + layout.map.h);
  });

  it('claims the framed window; only the hole is a jump surface', () => {
    expect(pointOverMinimap(layout, layout.panel.x + 1, layout.panel.y + 1)).toBe(true);
    expect(pointOverMinimap(layout, layout.panel.x + layout.panel.w + 1, layout.panel.y + 1)).toBe(false);
    const chromeX = layout.inner.x + layout.inner.w + 1;
    expect(pointOverMinimap(layout, chromeX, layout.inner.y + 1)).toBe(true);
    expect(pointOverMinimapHole(layout, chromeX, layout.inner.y + 1)).toBe(false);
    expect(pointOverMinimapHole(layout, layout.inner.x + 1, layout.inner.y + 1)).toBe(true);
  });
});

describe('zoomMinimapLayout', () => {
  const bounds = terrainWorldBounds(64, 64);
  const base = minimapLayout(bounds, 800, 1);
  const center = { x: bounds.minX + bounds.width / 2, y: bounds.minY + bounds.height / 2 };

  it('keeps the panel fixed and round-trips targets through the cropped projection', () => {
    const zoomed = zoomMinimapLayout(base, bounds, 4, center);
    expect(zoomed.panel).toBe(base.panel);
    expect(zoomed.inner).toBe(base.inner);
    expect(zoomed.scaleX).toBe(base.scaleX * 4);
    expect(zoomed.scaleY).toBe(base.scaleY * 4);
    const point = worldToMinimap(zoomed, bounds, center.x + 100, center.y - 50);
    const inverse = minimapToWorld(zoomed, bounds, point.x, point.y);
    expect(inverse.x).toBeCloseTo(center.x + 100);
    expect(inverse.y).toBeCloseTo(center.y - 50);
    expect(worldToMinimap(zoomed, bounds, center.x, center.y).x).toBeCloseTo(base.inner.x + base.inner.w / 2);
    expect(worldToMinimap(zoomed, bounds, center.x, center.y).y).toBeCloseTo(base.inner.y + base.inner.h / 2);
  });

  it('clamps out-of-world centres so zooming exposes no blank border', () => {
    for (const edge of [-100000, 100000]) {
      const zoomed = zoomMinimapLayout(base, bounds, 2, { x: edge, y: edge });
      expect(zoomed.map.x).toBeLessThanOrEqual(base.inner.x);
      expect(zoomed.map.y).toBeLessThanOrEqual(base.inner.y);
      expect(zoomed.map.x + zoomed.map.w).toBeGreaterThanOrEqual(base.inner.x + base.inner.w);
      expect(zoomed.map.y + zoomed.map.h).toBeGreaterThanOrEqual(base.inner.y + base.inner.h);
    }
  });

  it('clips a camera crossing the crop to the hole and omits a camera outside the crop', () => {
    const zoomed = zoomMinimapLayout(base, bounds, 4, center);
    const viewport = {
      minX: bounds.minX,
      minY: bounds.minY,
      maxX: bounds.minX + bounds.width,
      maxY: bounds.minY + bounds.height,
    };
    const clipped = viewportRectOnMinimap(zoomed, bounds, viewport);
    if (clipped === null) throw new Error('Expected a camera crossing the map');
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(clipped[key]).toBeCloseTo(base.inner[key]);
    expect(
      viewportRectOnMinimap(zoomed, bounds, {
        minX: bounds.minX,
        minY: bounds.minY,
        maxX: bounds.minX + 20,
        maxY: bounds.minY + 20,
      }),
    ).toBeNull();
  });
});

describe('click-to-jump camera', () => {
  it('centres the clicked world point at the viewport centre, keeping the zoom', () => {
    const bounds = terrainWorldBounds(64, 64);
    const layout = minimapLayout(bounds, 800, UISCALE);
    const target = tileToScreen(30, 12);
    const minimap = worldToMinimap(layout, bounds, target.x, target.y);
    const world = minimapToWorld(layout, bounds, minimap.x, minimap.y);
    const camera = cameraCenteredOnWorld(world.x, world.y, 2, 1280, 800);
    expect(target.x * 2 + camera.offsetX).toBeCloseTo(640);
    expect(target.y * 2 + camera.offsetY).toBeCloseTo(400);
    expect(camera.scale).toBe(2);
  });
});

describe('viewportRectOnMinimap', () => {
  const bounds = terrainWorldBounds(64, 64);
  const layout = minimapLayout(bounds, 800, UISCALE);

  it('clamps a view hanging off the map edge to a partial frame inside the picture', () => {
    const rect = viewportRectOnMinimap(layout, bounds, {
      minX: bounds.minX - 500,
      minY: bounds.minY - 500,
      maxX: bounds.minX + 500,
      maxY: bounds.minY + 500,
    });
    expect(rect).not.toBeNull();
    expect(rect?.x).toBeCloseTo(layout.map.x);
    expect(rect?.y).toBeCloseTo(layout.map.y);
  });

  it('returns null for a view entirely off the map', () => {
    expect(
      viewportRectOnMinimap(layout, bounds, {
        minX: -9000,
        minY: -9000,
        maxX: -8000,
        maxY: -8000,
      }),
    ).toBeNull();
  });
});

describe('stampDot', () => {
  const W = 8;
  const H = 6;
  const pixel = (rgba: Uint8Array, x: number, y: number): readonly number[] => {
    const o = (y * W + x) * 4;
    return [rgba[o] ?? 0, rgba[o + 1] ?? 0, rgba[o + 2] ?? 0, rgba[o + 3] ?? 0];
  };

  it('clips a dot straddling the buffer edge instead of wrapping', () => {
    const rgba = new Uint8Array(W * H * 4);
    stampDot(rgba, W, H, 0, 0, 1.5, 0xffffff); // 3×3 block centred on the corner
    expect(pixel(rgba, 0, 0)[3]).toBe(0xff);
    expect(pixel(rgba, 1, 1)[3]).toBe(0xff);
    // Nothing wrapped to the right edge of the rows above/below.
    expect(pixel(rgba, W - 1, 0)[3]).toBe(0);
    expect(pixel(rgba, W - 1, 1)[3]).toBe(0);
  });
});

describe('fillFogMask', () => {
  /** A 3×2 grid: the three states across the top row, all-visible below - so a row-major write is
   *  distinguishable from a transposed or wrongly strided one. */
  const GRID = {
    cellsWide: 3,
    cellsHigh: 2,
    stateAt: (c: number, r: number): number =>
      r > 0
        ? FOG_STATE.VISIBLE
        : ([FOG_STATE.VISIBLE, FOG_STATE.EXPLORED, FOG_STATE.UNEXPLORED][c] ?? FOG_STATE.UNEXPLORED),
  };
  const alphaLane = (rgba: Uint8Array): number[] =>
    Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3] ?? 0);

  it('grades the alpha lane by fog state, row-major, and tints only unexplored ground', () => {
    const rgba = new Uint8Array(GRID.cellsWide * GRID.cellsHigh * 4);
    fillFogMask(GRID, rgba);

    expect(alphaLane(rgba)).toEqual([0, FOG_EXPLORED_ALPHA, FOG_UNEXPLORED_ALPHA, 0, 0, 0]);
    // Visible ground is clear and explored ground dims under black; unexplored takes the opaque tint.
    expect(Array.from(rgba.subarray(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(rgba.subarray(4, 7))).toEqual([0, 0, 0]);
    expect(Array.from(rgba.subarray(8, 11))).toEqual([
      (FOG_UNEXPLORED_TINT >> 16) & 0xff,
      (FOG_UNEXPLORED_TINT >> 8) & 0xff,
      FOG_UNEXPLORED_TINT & 0xff,
    ]);
  });

  it('clears a cell that turned visible again on the next fill', () => {
    const rgba = new Uint8Array(4);
    fillFogMask({ cellsWide: 1, cellsHigh: 1, stateAt: () => FOG_STATE.UNEXPLORED }, rgba);
    expect(rgba[3]).toBe(FOG_UNEXPLORED_ALPHA);
    fillFogMask({ cellsWide: 1, cellsHigh: 1, stateAt: () => FOG_STATE.VISIBLE }, rgba);
    expect(Array.from(rgba)).toEqual([0, 0, 0, 0]);
  });

  it('rewrites only the changed cells of a mask copy into the picture a full fill writes', () => {
    const wide = 5;
    const high = 3;
    const view = (mask: number[]) =>
      fogViewOfMask({
        player: 0,
        mode: FOG_MODE.CLASSIC,
        cellsWide: wide,
        cellsHigh: high,
        generation: 0,
        mask: Uint8Array.from(mask),
      });
    const before = view([0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2]);
    const after = view([0, 1, 2, 2, 1, 2, 0, 0, 2, 0, 1, 2, 1, 1, 2]);
    const refilled = new Uint8Array(wide * high * 4);
    fillFogMask(before, refilled);
    const full = new Uint8Array(refilled.length);
    fillFogMask(after, full);

    expect(
      refillChangedFogCells(
        after,
        before.cells ?? new Uint8Array(),
        after.cells ?? new Uint8Array(),
        refilled,
      ),
    ).toBe(true);
    expect(Array.from(refilled)).toEqual(Array.from(full));
    expect(
      refillChangedFogCells(
        after,
        after.cells ?? new Uint8Array(),
        after.cells ?? new Uint8Array(),
        refilled,
      ),
    ).toBe(false);
  });
});

describe('central windows beside the minimap', () => {
  /** The reference viewport at 100%: 1280 × 720 design px. */
  const SCREEN = { width: 1280, height: 720 };
  /** The lowest y a central window reaches: the region's foot, above the beam. */
  const regionFloor = (screen: { width: number; height: number }): number => {
    const region = centralRegion(screen, 1);
    return region.y + region.h;
  };

  it('slides a central window clear of the minimap instead of covering its presses', () => {
    // The DOM plane takes every press inside a window, so a window over the corner kills the minimap.
    const minimapOf = (screen: { width: number; height: number }) =>
      minimapLayout(terrainWorldBounds(64, 64), screen.height, 1, 'l', screen.width).panel;
    const box = (screen: { width: number; height: number }, width: number) =>
      centralWindowBox(screen, 1, width, minimapOf(screen));
    const minimapRight = (screen: { width: number; height: number }): number => {
      const panel = minimapOf(screen);
      return panel.x + panel.w;
    };

    // Wide enough to reach the corner when centred: it starts at the minimap's right edge instead.
    expect(box(SCREEN, 900).x).toBe(minimapRight(SCREEN));
    // The reachable narrow planes: 1280x720 at the slider's 1.5 maximum, and 1280x1024 by default.
    for (const narrow of [
      { width: 910, height: 512 },
      { width: 1024, height: 819 },
    ]) {
      const x = box(narrow, 640).x;
      expect(x).toBeGreaterThanOrEqual(minimapRight(narrow));
      expect(x + 640).toBeLessThanOrEqual(narrow.width);
    }
    // A window the centre already clears stays centred.
    expect(box(SCREEN, 500)).toEqual(centralWindowBox(SCREEN, 1, 500, null));
    // One too wide for the free space keeps its right edge on screen rather than clearing the corner.
    expect(box(SCREEN, 1100).x).toBe(SCREEN.width - 1100);
    expect(box({ width: 400, height: 720 }, 640).x).toBe(0);
    // A minimap that sits wholly below the region's floor never moves a window.
    const belowFloor = { x: 0, y: regionFloor(SCREEN) + 1, w: 400, h: 10 };
    expect(centralWindowBox(SCREEN, 1, 1100, belowFloor).x).toBe(centralWindowOrigin(SCREEN, 1, 1100).x);
  });
});
