import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import { OPENING_PAD, type OpeningPages } from '../../../src/gpu/lighting/opening-page.js';
import { LitOpenings } from '../../../src/gpu/sprite-pool/lit-openings.js';
import type { PlainPooledEntity } from '../../../src/gpu/sprite-pool/pooled-entity.js';

const lightsAt = (x: number) =>
  bodyLights([{ kind: 'door', outline: [x, -20, x + 8, -20, x + 8, -4, x, -4] }]);

/** A pooled house: a shadow, its body, and a sign over it. */
function house() {
  const container = new Container();
  const sprites = [new Sprite(), new Sprite(), new Sprite()];
  container.addChild(...sprites);
  const frame = {};
  const slotLayers = [
    { shadow: true, boundsExempt: true },
    { frame, scale: 1 },
    { frame: {}, scale: 1, boundsExempt: true },
  ];
  return { container, sprites, slotLayers } as unknown as PlainPooledEntity;
}

const pages = () => {
  const get = vi.fn(() => [new Texture({ source: Texture.WHITE.source })]);
  return { get, asPages: { get } as unknown as OpeningPages };
};
const draw = (lit: LitOpenings, show: () => void) => {
  lit.begin();
  show();
  lit.end();
};

describe('LitOpenings', () => {
  it('lays the lit opening right over the body, at its share of the light', () => {
    const lit = new LitOpenings(pages().asPages);
    const pe = house();
    draw(lit, () => lit.show(pe, lightsAt(10), 0.5));
    const over = pe.container.children[2] as Container;
    expect(pe.container.children).toHaveLength(4);
    const [opening] = over.children;
    expect([opening?.x, opening?.y, opening?.alpha]).toEqual([10 - OPENING_PAD, -20 - OPENING_PAD, 0.5]);
  });

  it('paints a body once while it holds, again when another tier stands there, and lets go at daybreak', () => {
    const { get, asPages } = pages();
    const lit = new LitOpenings(asPages);
    const pe = house();
    const lights = lightsAt(10);
    draw(lit, () => lit.show(pe, lights, 1));
    draw(lit, () => lit.show(pe, lights, 0.5));
    expect(get).toHaveBeenCalledTimes(1);
    draw(lit, () => lit.show(pe, lightsAt(30), 1));
    expect(get).toHaveBeenCalledTimes(2);
    const over = pe.container.children[2] as Container;
    expect(over.children.map(({ x }) => x)).toEqual([30 - OPENING_PAD]);
    draw(lit, () => {});
    expect(pe.container.children).toHaveLength(3);
  });
});
