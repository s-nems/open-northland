import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import type { OpeningPages, PaintedOpenings } from '../../../src/gpu/lighting/opening-page.js';
import { LitOpenings } from '../../../src/gpu/sprite-pool/lit-openings.js';
import type { PlainPooledEntity } from '../../../src/gpu/sprite-pool/pooled-entity.js';

const FULL_NIGHT = 1;
const HOUSE = 7;
/** The fade of a house whose lamps all burn. */
const WHOLE = 1;
const lights = () => bodyLights([{ kind: 'door', outline: [0, -20, 8, -20, 8, -4, 0, -4] }]);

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
  const get = vi.fn((_layer: unknown): readonly PaintedOpenings[] | undefined => [
    { texture: new Texture({ source: Texture.WHITE.source }), left: 10, top: -20 },
  ]);
  return { get, asPages: { get, beginFrame: () => {} } as unknown as OpeningPages };
};
const draw = (lit: LitOpenings, show: () => void) => {
  lit.begin();
  show();
  lit.end();
};

describe('LitOpenings', () => {
  it('lays the lit openings right over the body', () => {
    const lit = new LitOpenings(pages().asPages);
    const pe = house();
    draw(lit, () => lit.show(pe, lights(), HOUSE, FULL_NIGHT, WHOLE));
    const over = pe.container.children[2] as Container;
    expect(pe.container.children).toHaveLength(4);
    const [picture] = over.children;
    expect([picture?.x, picture?.y, picture?.alpha]).toEqual([10, -20, 1]);
  });

  it('paints a body once while it holds, again when another tier stands there, and lets go at daybreak', () => {
    const { get, asPages } = pages();
    const lit = new LitOpenings(asPages);
    const pe = house();
    const first = lights();
    draw(lit, () => lit.show(pe, first, HOUSE, FULL_NIGHT, WHOLE));
    draw(lit, () => lit.show(pe, first, HOUSE, 0.5, WHOLE));
    expect(get).toHaveBeenCalledTimes(1);
    draw(lit, () => lit.show(pe, lights(), HOUSE, FULL_NIGHT, WHOLE));
    expect(get).toHaveBeenCalledTimes(2);
    expect(pe.container.children).toHaveLength(4);
    draw(lit, () => {});
    expect(pe.container.children).toHaveLength(3);
  });

  it('shows the light of a doorway again over the door that opens in it, until it closes', () => {
    const { get, asPages } = pages();
    const lit = new LitOpenings(asPages);
    const pe = house();
    const ofHouse = lights();
    const open = pe.slotLayers.map((layer, at) => (at === 2 ? { ...layer, openDoor: true } : layer));
    draw(lit, () =>
      lit.show({ ...pe, slotLayers: open } as PlainPooledEntity, ofHouse, HOUSE, FULL_NIGHT, WHOLE),
    );
    expect(get.mock.calls.map(([layer]) => layer)).toEqual([open[1], open[2]]);
    expect(pe.container.children.map((node) => node instanceof Sprite)).toEqual([
      true,
      true,
      false,
      true,
      false,
    ]);
    draw(lit, () => lit.show(pe, ofHouse, HOUSE, FULL_NIGHT, WHOLE));
    expect(pe.container.children).toHaveLength(4);
  });

  it('shows nothing until the picture is painted, and dims with the lamps of a damaged house', () => {
    const { get, asPages } = pages();
    const lit = new LitOpenings(asPages);
    const pe = house();
    const ofHouse = lights();
    get.mockReturnValueOnce(undefined);
    let scale: number | undefined;
    draw(lit, () => (scale = lit.show(pe, ofHouse, HOUSE, FULL_NIGHT, WHOLE)));
    expect(scale).toBeUndefined();
    expect(pe.container.children).toHaveLength(3);
    draw(lit, () => (scale = lit.show(pe, ofHouse, HOUSE, FULL_NIGHT, 0.5)));
    expect(scale).toBe(1);
    expect((pe.container.children[2] as Container).children[0]?.alpha).toBe(0.5);
  });
});
