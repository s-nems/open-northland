import { describe, expect, it } from 'vitest';
import { visibleNodes } from '../../../../src/entries/editor/layers/range.js';

describe('visibleNodes', () => {
  it('takes every node whose diamond reaches the view, raised ones from below it too, inside the map', () => {
    const nodes = { width: 100, height: 100 };
    // Nodes stand 34 px apart in a row and 19 px between rows; a diamond reaches 17 px and 19 px out.
    const view = { minX: 340, maxX: 680, minY: 190, maxY: 380 };
    const flat = visibleNodes(view, 0, nodes);
    const raised = visibleNodes(view, 95, nodes);
    expect(flat).not.toBeNull();
    expect(flat?.x0).toBeLessThanOrEqual(9);
    expect(flat?.x1).toBeGreaterThanOrEqual(20);
    expect(flat?.y0).toBeLessThanOrEqual(9);
    expect(flat?.y1).toBeGreaterThanOrEqual(21);
    expect(raised?.y1).toBeGreaterThanOrEqual(26);
    expect(visibleNodes({ minX: -900, maxX: -500, minY: 0, maxY: 100 }, 0, nodes)).toBeNull();
  });
});
