import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { drawLabelPlate, LABEL_BACK, NOTE_EDGE } from '../../../src/editor/layers/map-label.js';

/** What a plate's drawing holds: its box and, per instruction, what it does and how opaque. */
function drawn(plate: Graphics) {
  const { bounds, instructions } = plate.context;
  return {
    box: [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY],
    steps: instructions.map((step) => {
      const style = 'style' in step.data ? step.data.style : null;
      return [step.action, typeof style === 'object' && style !== null ? style.alpha : null];
    }),
  };
}

describe('the plate behind a word over the map', () => {
  it('pads its words 6 px across and 3 px up and down on a 0.94 back, edged only where an edge is given', () => {
    const words = { left: -20, top: 16, width: 40, height: 15 };
    const plain = new Graphics();
    drawLabelPlate(plain, words, LABEL_BACK, null);
    expect(drawn(plain)).toEqual({ box: [-26, 13, 26, 34], steps: [['fill', 0.94]] });
    const edged = new Graphics();
    drawLabelPlate(edged, words, LABEL_BACK, NOTE_EDGE);
    expect(drawn(edged).steps).toEqual([
      ['fill', 0.94],
      ['stroke', 1],
    ]);
  });
});
