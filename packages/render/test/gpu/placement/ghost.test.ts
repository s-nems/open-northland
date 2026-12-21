import { Graphics, Mesh, Sprite, Texture, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { PlacementGhostLayer } from '../../../src/gpu/placement/ghost.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import type { LookArt, SpriteAtlas, SpriteSheet } from '../../../src/index.js';
import { lookBinding } from '../../support/fixtures.js';

/**
 * The build cursor ghost mints its stack through the same resolver a placed building uses, so it previews
 * what will draw. The fixture's fake TextureSource is never sampled.
 */
const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const source = {} as TextureSource;
const BODY_BOB = 70;
const HOUSE_TYPE = 13;
const VIKING_HOUSE = 1;
const SARACEN_HOUSE = 4;
const SARACEN_BOB = 12;
const atlas: SpriteAtlas = {
  width: 100,
  height: 10,
  frames: new Map([
    [BODY_BOB, { x: 0, y: 0, width: 10, height: 10, offsetX: -5, offsetY: -10 }],
    [SARACEN_BOB, { x: 20, y: 0, width: 10, height: 10, offsetX: -5, offsetY: -10 }],
  ]),
};
const sheet: SpriteSheet = {
  source,
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: {
    settler: 1,
    resource: 1,
    building: lookBinding(
      {
        [VIKING_HOUSE]: { body: { layer: 'houses', bob: BODY_BOB } },
        [SARACEN_HOUSE]: { body: { layer: 'houses', bob: SARACEN_BOB } },
      },
      { default: BODY_BOB },
    ),
  },
  families: { houses: { source, atlas } },
  familyScales: { houses: 2 }, // a non-unit scale so the offset*scale / scale.set steps are pinned
};

describe('PlacementGhostLayer', () => {
  it('rebuilds a work-flag cursor when its colour changes', () => {
    const flags: SpriteSheet = {
      ...sheet,
      bindings: {
        ...sheet.bindings,
        stockpile: {
          byGood: {},
          flag: [0],
          default: 0,
          flagsByPlayer: {
            1: [{ layer: 'houses', bob: BODY_BOB }],
            2: [{ layer: 'houses', bob: SARACEN_BOB }],
          },
        },
      },
    };
    const layer = new PlacementGhostLayer(flags, new TextureCache());
    layer.set({ kind: 'flag', col: 2, row: 3, player: 1 }, FLAT);
    const first = layer.container.children[0] as Sprite;
    expect(first.texture.frame.x).toBe(0);
    layer.set({ kind: 'flag', col: 2, row: 3, player: 2 }, FLAT);
    expect((layer.container.children[0] as Sprite).texture.frame.x).toBe(20);
    expect(first.destroyed).toBe(true);
    layer.destroy();
  });

  it("draws a held building's defence range on the ground under its anchor, and drops it with the ghost", () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE }, FLAT);
    expect(layer.rangeContainer.visible).toBe(false);

    layer.set(
      {
        kind: 'building',
        col: 4,
        row: 6,
        buildingType: HOUSE_TYPE,
        look: VIKING_HOUSE,
        defenceRangeNodes: 10,
      },
      FLAT,
    );
    expect(layer.rangeContainer.visible).toBe(true);
    expect([layer.rangeContainer.x, layer.rangeContainer.y]).toEqual([layer.container.x, layer.container.y]);
    expect(layer.rangeContainer.children).toHaveLength(1);

    layer.set(
      {
        kind: 'building',
        col: 4,
        row: 6,
        buildingType: HOUSE_TYPE,
        look: VIKING_HOUSE,
        blessingRangeNodes: 10,
      },
      FLAT,
    );
    const aura = layer.rangeContainer.children[0];
    if (!(aura instanceof Mesh)) throw new Error('missing aura');
    expect(layer.rangeContainer.children).toHaveLength(1);
    expect(aura.tint).toBe(0xc5edff);

    layer.set(null, FLAT);
    expect(layer.rangeContainer.visible).toBe(false);
  });

  it("marks the held building's plot on the ground, rebuilds it per anchor and turns both red when refused", () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    const held = { kind: 'building', buildingType: HOUSE_TYPE, look: VIKING_HOUSE } as const;
    const plotAt = (col: number, row: number) => ({
      cells: [{ col, row }],
      grown: [
        { col, row },
        { col: col + 1, row },
      ],
      door: { col, row: row + 1 },
    });
    layer.set({ ...held, col: 4, row: 6, plot: plotAt(4, 6) }, FLAT);
    const first = layer.plotContainer.children[0];
    expect(layer.plotContainer.children).toHaveLength(1);
    const openAlpha = layer.container.alpha;

    // The same anchor handed again keeps the plot; the ghost follows the cursor every frame.
    layer.set({ ...held, col: 4, row: 6, plot: plotAt(4, 6) }, FLAT);
    expect(layer.plotContainer.children[0]).toBe(first);

    layer.set({ ...held, col: 5, row: 6, plot: plotAt(5, 6), refused: true }, FLAT);
    expect(first?.destroyed).toBe(true);
    expect(layer.plotContainer.children).toHaveLength(1);
    const body = layer.container.children[0];
    if (!(body instanceof Sprite)) throw new Error('expected a sprite');
    expect(body.tint).not.toBe(0xffffff);
    expect(layer.container.alpha).toBeLessThan(openAlpha);

    layer.set(null, FLAT);
    expect(layer.plotContainer.children).toHaveLength(0);
    layer.destroy();
  });

  it('mints the building body sprite at its resolved layer offset and scale', () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE }, FLAT);
    expect(layer.container.visible).toBe(true);
    expect(layer.container.children).toHaveLength(1);
    const spr = layer.container.children[0];
    expect(spr).toBeInstanceOf(Sprite);
    if (!(spr instanceof Sprite)) throw new Error('expected a sprite');
    expect(spr.position.x).toBe(-10); // frame.offsetX (-5) * scale (2)
    expect(spr.position.y).toBe(-20); // frame.offsetY (-10) * scale (2)
    expect(spr.scale.x).toBe(2);
  });

  it('previews the look the placement puts down', () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: SARACEN_HOUSE }, FLAT);
    const spr = layer.container.children[0];
    if (!(spr instanceof Sprite)) throw new Error('expected a sprite');
    expect(spr.texture.frame.x).toBe(20); // the saracen bob, not the viking one at x 0
    // The cached stack is keyed by look, so switching looks rebuilds rather than reusing the body.
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE }, FLAT);
    const viking = layer.container.children[0];
    if (!(viking instanceof Sprite)) throw new Error('expected a sprite');
    expect(viking.texture.frame.x).toBe(0);
  });

  it('draws a look whose art loads after it was picked once the sheet says it grew', () => {
    const WONDER_HOUSE = 9;
    const binding = lookBinding({}, { default: { layer: 'houses', bob: BODY_BOB } });
    const layer = new PlacementGhostLayer(
      { ...sheet, bindings: { ...sheet.bindings, building: binding } },
      new TextureCache(),
    );
    const ghost = { kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: WONDER_HOUSE } as const;
    const frameX = (): number => {
      const spr = layer.container.children[0];
      if (!(spr instanceof Sprite)) throw new Error('expected a sprite');
      return spr.texture.frame.x;
    };
    layer.set(ghost, FLAT);
    expect(frameX()).toBe(0); // the default house
    const art: LookArt = { level: 0, stages: [{ bodies: [{ layer: 'houses', bob: SARACEN_BOB }] }] };
    (binding.byLook as (LookArt | undefined)[])[WONDER_HOUSE] = art;
    layer.set(ghost, FLAT);
    expect(frameX()).toBe(0); // the stack is cached until the sheet grows
    layer.sheetGrew();
    layer.set(ghost, FLAT);
    expect(frameX()).toBe(20);
  });

  it('falls back to a placeholder diamond when no sheet resolves a frame', () => {
    const layer = new PlacementGhostLayer(undefined, new TextureCache());
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE }, FLAT);
    expect(layer.container.children).toHaveLength(1);
    expect(layer.container.children[0]).toBeInstanceOf(Graphics);
  });

  it('draws a gate as the gate itself over the walls it replaces, red where the cut is refused', () => {
    const GATE = 698;
    const gateSheet: SpriteSheet = {
      ...sheet,
      bindings: {
        ...sheet.bindings,
        palisade: { byGfxIndex: { [GATE]: [{ layer: 'houses', bob: BODY_BOB }] }, default: 0 },
      },
    };
    const layer = new PlacementGhostLayer(gateSheet, new TextureCache());
    layer.set({ kind: 'gate', col: 4, row: 6, gfxIndex: GATE, ok: true }, FLAT);
    const body = layer.container.children[0];
    if (!(body instanceof Sprite)) throw new Error('expected a sprite');
    expect(body.texture.frame.x).toBe(0);
    expect(body.tint).toBe(0xffffff);
    expect(layer.container.zIndex).toBe(Number.MAX_SAFE_INTEGER);

    // A gate draws on its node, as its wall does.
    expect(layer.container.x).toBe(4 * 34);

    layer.set({ kind: 'gate', col: 4, row: 6, gfxIndex: GATE, ok: false }, FLAT);
    const refused = layer.container.children[0];
    if (!(refused instanceof Sprite)) throw new Error('expected a sprite');
    expect(refused.tint).not.toBe(0xffffff);

    // A run that closes a wall draws each piece after the held one where it will stand.
    layer.set(
      { kind: 'gate', col: 4, row: 6, gfxIndex: GATE, ok: true, more: [{ col: 8, row: 6, gfxIndex: GATE }] },
      FLAT,
    );
    const [held, next] = layer.container.children;
    if (!(held instanceof Sprite) || !(next instanceof Sprite)) throw new Error('expected two sprites');
    expect(next.x - held.x).toBe((8 - 4) * 34);
    expect(next.y).toBe(held.y);
  });

  it("tints a warned building's body and rebuilds the plain one without the warning", () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    layer.set(
      { kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE, warn: true },
      FLAT,
    );
    const warned = layer.container.children[0];
    if (!(warned instanceof Sprite)) throw new Error('expected a sprite');
    expect(warned.tint).not.toBe(0xffffff);

    // Back on a coast that builds ships, the same body draws untinted anew.
    layer.set({ kind: 'building', col: 4, row: 6, buildingType: HOUSE_TYPE, look: VIKING_HOUSE }, FLAT);
    const plain = layer.container.children[0];
    if (!(plain instanceof Sprite)) throw new Error('expected a sprite');
    expect(plain.tint).toBe(0xffffff);
    expect(warned.destroyed).toBe(true);
  });

  it('stakes the open and blocked nodes of a line and lets the string pass the built ones', () => {
    const stakes = { open: new Texture(), blocked: new Texture(), ring: new Texture() };
    const layer = new PlacementGhostLayer(sheet, new TextureCache(), stakes);
    layer.set(
      {
        kind: 'line',
        anchored: true,
        nodes: [
          { col: 4, row: 6, state: 'built' },
          { col: 5, row: 6, state: 'open' },
          { col: 6, row: 6, state: 'blocked' },
        ],
      },
      FLAT,
    );
    const [string, ...marks] = layer.container.children;
    expect(string).toBeInstanceOf(Graphics);
    expect(marks.map((mark) => (mark instanceof Sprite ? mark.texture : null))).toEqual([
      stakes.open,
      stakes.blocked,
    ]);
  });

  it('lays a road plan along a band, outlines the plots it orders and marks a refused one red', () => {
    const roads = { open: new Texture(), blocked: new Texture(), claimed: new Texture() };
    const layer = new PlacementGhostLayer(sheet, new TextureCache(), undefined, roads);
    layer.set(
      {
        kind: 'line',
        anchored: true,
        marker: 'road',
        nodes: [
          { col: 4, row: 6, state: 'built' },
          { col: 5, row: 6, state: 'open' },
          { col: 6, row: 6, state: 'blocked' },
        ],
      },
      FLAT,
    );
    const [band, ring, open, rim, refused, ...rest] = layer.container.children;
    expect(rest).toEqual([]);
    expect(band).toBeInstanceOf(Graphics);
    expect(ring).toBeInstanceOf(Graphics);
    expect(open instanceof Sprite ? open.texture : null).toBe(roads.open);
    expect(rim).toBeInstanceOf(Graphics);
    // A refused plot is its art tinted red under a cross.
    const [plot, cross] = refused?.children ?? [];
    if (!(plot instanceof Sprite)) throw new Error('expected the plot sprite');
    expect(plot.texture).toBe(roads.blocked);
    expect(plot.tint).not.toBe(0xffffff);
    expect(cross).toBeInstanceOf(Graphics);
  });

  it('crosses out only the sites a cancel line withdraws, with no plot of its own', () => {
    const roads = { open: new Texture(), blocked: new Texture(), claimed: new Texture() };
    const layer = new PlacementGhostLayer(sheet, new TextureCache(), undefined, roads);
    layer.set(
      {
        kind: 'line',
        anchored: true,
        marker: 'roadCancel',
        nodes: [
          { col: 4, row: 6, state: 'built' },
          { col: 5, row: 6, state: 'open' },
          { col: 6, row: 6, state: 'built' },
        ],
      },
      FLAT,
    );
    const children = layer.container.children;
    expect(children).toHaveLength(3);
    expect(children.every((child) => child instanceof Graphics)).toBe(true);
    // The same nodes as a road plan draw anew.
    const [band] = children;
    layer.set(
      {
        kind: 'line',
        anchored: true,
        marker: 'road',
        nodes: [
          { col: 4, row: 6, state: 'built' },
          { col: 5, row: 6, state: 'open' },
          { col: 6, row: 6, state: 'built' },
        ],
      },
      FLAT,
    );
    expect(layer.container.children[0]).not.toBe(band);
  });

  it('keeps a line built while each frame hands the same plan anew, and rebuilds when it changes', () => {
    const layer = new PlacementGhostLayer(sheet, new TextureCache());
    const line = (state: 'open' | 'blocked') => ({
      kind: 'line' as const,
      anchored: true,
      nodes: [
        { col: 4, row: 6, state: 'open' as const },
        { col: 5, row: 6, state },
      ],
    });
    layer.set(line('open'), FLAT);
    const [string] = layer.container.children;
    layer.set(line('open'), FLAT);
    expect(layer.container.children[0]).toBe(string);
    layer.set(line('blocked'), FLAT);
    expect(layer.container.children[0]).not.toBe(string);
  });
});
