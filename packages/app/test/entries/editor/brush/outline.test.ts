import { describe, expect, it } from 'vitest';
import { createBrushOutline } from '../../../../src/entries/editor/brush/outline.js';

const CELLS = { width: 8, height: 8, liftAt: () => 0 };

describe('the brush outline', () => {
  it('takes a tool’s last draw after it was disposed without throwing, as a view torn down ends a stroke', () => {
    const outline = createBrushOutline(CELLS);
    outline.show({ hx: 4, hy: 4 }, { reach: 2, shape: 'circle' });
    outline.dispose();
    expect(() => outline.show({ hx: 5, hy: 4 }, { reach: 2, shape: 'circle' })).not.toThrow();
    expect(() => outline.show(null, { reach: 2, shape: 'circle' })).not.toThrow();
  });
});
