import { describe, expect, it } from 'vitest';
import { mapZoomParam } from '../../../src/view/camera/map-params.js';

describe('mapZoomParam', () => {
  it("pins the opening zoom inside the view's range, and opens at the fallback without one", () => {
    const range = { min: 0.2, max: 3 };
    const zoom = (value: string | null): number =>
      mapZoomParam(new URLSearchParams(value === null ? '' : `zoom=${value}`), 0.55, range);
    expect(zoom('0.25')).toBe(0.25);
    expect(zoom('0.05')).toBe(0.2);
    expect(zoom('8')).toBe(3);
    expect(zoom(null)).toBe(0.55);
  });
});
