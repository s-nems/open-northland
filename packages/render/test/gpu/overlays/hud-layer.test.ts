import { Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { HudPlacement } from '../../../src/data/hud/index.js';
import { HudLayer } from '../../../src/gpu/overlays/hud-layer.js';

/** A placed HUD panel with the given row strings; the positions do not matter here. */
function placement(...texts: string[]): HudPlacement {
  return {
    panelX: 8,
    panelY: 8,
    width: 200,
    height: 24 + 16 * texts.length,
    rows: texts.map((text, i) => ({ x: 16, y: 16 + 16 * i, text })),
  };
}

function rowTexts(layer: HudLayer): Text[] {
  return layer.container.children.filter((c): c is Text => c instanceof Text);
}

describe('HudLayer - retained rows + change detection', () => {
  it('toggles visibility for an absent frame and back, keeping the pooled rows', () => {
    const layer = new HudLayer();
    layer.draw({ placement: placement('a', 'b') });
    expect(layer.container.visible).toBe(true);
    expect(rowTexts(layer)).toHaveLength(2);
    layer.draw(undefined);
    expect(layer.container.visible).toBe(false);
    expect(rowTexts(layer)).toHaveLength(2); // hidden, not torn down
    layer.draw({ placement: placement('a', 'b') });
    expect(layer.container.visible).toBe(true);
  });
});
