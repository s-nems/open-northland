import { Container, Rectangle, Sprite, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { type Camera, ONE, type Viewport } from '../../../src/data/projection/index.js';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { PalettedQuad } from '../../../src/gpu/paletted-sprite/index.js';
import { palettedLutOf } from '../../../src/gpu/pixel-art/registry.js';
import { type BindFrame, LayerBinder } from '../../../src/gpu/sprite-pool/bind-layers.js';
import { type PoolFrame, SpritePool, settlerPalette } from '../../../src/gpu/sprite-pool/index.js';
import { HumanPaletteRow } from '../../../src/gpu/sprite-pool/layers/human-palette-row.js';
import { LayerBuffer, type ResolvedLayer } from '../../../src/gpu/sprite-pool/layers/resolved-layer.js';
import { pushVehicleYardSiteLayers } from '../../../src/gpu/sprite-pool/layers/vehicle.js';
import { createPooled } from '../../../src/gpu/sprite-pool/pooled-entity.js';
import { HUMAN_HEAD_ROW_OFFSET } from '../../../src/gpu/textures/human-palette-lut.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { DEFAULT_SHADOW_STYLE, type ShadowStyle } from '../../../src/gpu/world-batch/shadow-style.js';
import type { DrawItem, SpriteAtlas, SpriteSheet } from '../../../src/index.js';
import { entity, lookBinding, snapshotOf } from '../../support/fixtures.js';
import { syntheticHumanLut } from '../../support/human-palettes.js';

/**
 * A settler binds team-coloured PalettedQuads only when both the indexed characters and the human palette
 * LUT are loaded. A vehicle's PalettedSprite mesh stays with the browser scenes: it needs a DOM canvas to
 * construct, since Pixi probes fragment precision.
 */

const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const CAMERA: Camera = { offsetX: 0, offsetY: 0 };
const VIEW_ALL: Viewport = { minX: -1e6, maxX: 1e6, minY: -1e6, maxY: 1e6 };
const source = new TextureSource({ width: 64, height: 64 });

const BODY_BOB = 1;
const atlas: SpriteAtlas = {
  width: 32,
  height: 32,
  frames: new Map([[BODY_BOB, { x: 0, y: 0, width: 16, height: 32, offsetX: -8, offsetY: -32 }]]),
};
/** A one-character sheet without a palette LUT: every job resolves to the same body at idle. */
const sheet: SpriteSheet = {
  source,
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: { settler: BODY_BOB, resource: 1, building: 1 },
  characters: { byJob: {}, default: { body: { source, atlas }, binding: { idle: BODY_BOB } } },
};

function poolFrame(snapshot: ReturnType<typeof snapshotOf>, shadowStyle?: ShadowStyle): PoolFrame {
  return {
    snapshot,
    viewport: VIEW_ALL,
    tick: 0,
    camera: CAMERA,
    screenW: 800,
    screenH: 600,
    elevation: FLAT,
    alpha: 1,
    shadowStyle,
  };
}

describe('SpritePool - a unit with a visual scale draws and picks larger about its feet', () => {
  const TALLER_PCT = 120;
  const boundsOf = (marker: Record<string, unknown>) => {
    const pool = new SpritePool(new Container(), new TextureCache(), sheet);
    pool.reconcile(poolFrame(snapshotOf([entity(1, 0, 0, { Settler: { tribe: 0 }, ...marker })])));
    const bounds = pool.boundsOf(1);
    if (bounds === undefined) throw new Error('a drawn settler must stamp bounds');
    return bounds;
  };

  it('grows the picking box by its scale while the feet stay on the same spot', () => {
    const plain = boundsOf({});
    const taller = boundsOf({ VisualScale: { pct: TALLER_PCT } });
    const factor = TALLER_PCT / 100;
    expect(taller.maxY).toBeCloseTo(plain.maxY);
    expect(taller.maxY - taller.minY).toBeCloseTo((plain.maxY - plain.minY) * factor);
    expect(taller.maxX - taller.minX).toBeCloseTo((plain.maxX - plain.minX) * factor);
    expect((taller.minX + taller.maxX) / 2).toBeCloseTo((plain.minX + plain.maxX) / 2);
  });
});

describe('SpritePool - a plain character shadow draws under the body without moving its box', () => {
  // The silhouette is wider and shorter than the body, as the decoded `_s` twins are, so a box that
  // counted it would be unmistakable - and the picker's box is what a click on the shadow would hit.
  const SHADOW_WIDTH = 40;
  const shadowAtlas: SpriteAtlas = {
    width: 64,
    height: 16,
    frames: new Map([
      [BODY_BOB, { x: 0, y: 0, width: SHADOW_WIDTH, height: 12, offsetX: -20, offsetY: -12 }],
    ]),
  };
  const shadowed: SpriteSheet = {
    ...sheet,
    characters: {
      byJob: {},
      default: {
        body: { source, atlas, shadow: { source, atlas: shadowAtlas } },
        binding: { idle: BODY_BOB },
      },
    },
  };

  it('binds both layers and stamps the body rect alone', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), shadowed);

    pool.reconcile(poolFrame(snapshotOf([entity(1, 0, 0, { Settler: { tribe: 0 } })])));

    const container = layer.children[0] as Container;
    expect(container.children.filter((c) => c.visible).length).toBe(2);
    const bounds = pool.boundsOf(1);
    if (bounds === undefined) throw new Error('a drawn settler must stamp bounds');
    expect(bounds.maxX - bounds.minX).toBe(16); // the body frame's width, not the silhouette's
    expect(bounds.maxY - bounds.minY).toBe(32);
  });

  it('swaps the blob for the projected cast, out of the pixel picker and off the box', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), shadowed);

    pool.reconcile(poolFrame(snapshotOf([entity(1, 0, 0, { Settler: { tribe: 0 } })]), DEFAULT_SHADOW_STYLE));

    const container = layer.children[0] as Container;
    const visible = container.children.filter((c) => c.visible);
    expect(visible.length).toBe(2); // the cast and the body: one shadow per character
    expect(visible.some((c) => c instanceof Sprite && c.texture.frame.width === SHADOW_WIDTH)).toBe(false);
    const bounds = pool.boundsOf(1);
    if (bounds === undefined) throw new Error('a drawn settler must stamp bounds');
    expect(bounds.maxX - bounds.minX).toBe(16); // still the body rect: the cast is exempt
    expect(bounds.maxY - bounds.minY).toBe(32);
  });
});

describe('LayerBinder - a paletted character binds its silhouette on a plain sprite of its own', () => {
  const lut = syntheticHumanLut();
  const shadowSource = new TextureSource({ width: 64, height: 64 });
  const shadowLayer: ResolvedLayer = {
    source: shadowSource,
    frame: { x: 0, y: 0, width: 20, height: 8, offsetX: -10, offsetY: -6 },
    scale: 1,
    boundsExempt: true,
    shadow: true,
    castReplaced: true,
  };
  const item: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, tribe: 0 };
  const bindFrame: BindFrame = { camera: CAMERA, screenW: 800, screenH: 600 };
  const paletted = () => {
    const pe = createPooled('settler', lut);
    if (!pe.paletted) throw new Error('a LUT must create the paletted variant');
    return pe;
  };

  it('draws the silhouette ahead of the body quads, on no quad slot, stamping no bounds', () => {
    const binder = new LayerBinder(new TextureCache(), { ...sheet, palette: lut });
    const pe = paletted();
    // A body layer from an earlier frame: the silhouette must still land first in child order.
    const earlier = new Sprite();
    pe.container.addChild(earlier);

    binder.bind(pe, item, [shadowLayer], bindFrame, 1);

    expect(pe.shadows[0]?.visible).toBe(true);
    expect(pe.container.children[0]).toBe(pe.shadows[0]);
    expect(pe.sprites.length).toBe(0); // the silhouette never consumes a body slot
    expect(pe.shadows[0]?.texture.source).toBe(shadowSource);
    expect(pe.boundsFrame).toBe(-1); // bounds-exempt and alone, so nothing is pickable
    expect(pe.container.children[1]).toBe(earlier);
  });

  it('hides the silhouette on a later frame whose bob has none', () => {
    const binder = new LayerBinder(new TextureCache(), { ...sheet, palette: lut });
    const pe = paletted();
    binder.bind(pe, item, [shadowLayer], bindFrame, 1);
    const spr = pe.shadows[0];

    binder.bind(pe, item, [], bindFrame, 2);

    expect(pe.shadows[0]).toBe(spr); // retained, not re-minted
    expect(spr?.alpha).toBe(0);
    expect(spr?.texture).toBe(Texture.EMPTY);
  });
});

describe('LayerBinder - a paletted character body draws as a batched quad through its LUT', () => {
  const lut = syntheticHumanLut();
  const indexed = new TextureSource({ width: 64, height: 64 });
  const body: ResolvedLayer = {
    source: indexed,
    frame: { x: 0, y: 0, width: 16, height: 32, offsetX: -8, offsetY: -32 },
    scale: 2,
    atlasW: 64,
    atlasH: 64,
  };
  const OWNER = 3;
  const item: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, tribe: 0, player: OWNER };
  const head: ResolvedLayer = { ...body, frame: { ...body.frame, y: 32 }, head: true };
  const paletted = () => {
    const pe = createPooled('settler', lut);
    if (!pe.paletted) throw new Error('a LUT must create the paletted variant');
    return pe;
  };
  const quadAt = (pe: ReturnType<typeof paletted>, slot: number): PalettedQuad => {
    const quad = pe.sprites[slot];
    if (!(quad instanceof PalettedQuad)) throw new Error('a character layer must bind a PalettedQuad');
    return quad;
  };

  it("binds each layer on a quad that names the entity's LUT, the body on its own row", () => {
    const palettedSheet = { ...sheet, palette: lut };
    const binder = new LayerBinder(new TextureCache(), palettedSheet);
    const pe = paletted();

    binder.bind(pe, item, [body, head], { camera: CAMERA, screenW: 800, screenH: 600 }, 1);

    const [bodyQuad, headQuad] = [quadAt(pe, 0), quadAt(pe, 1)];
    expect(palettedLutOf(bodyQuad.texture)).toBe(lut.source);
    expect(bodyQuad.texture.frame.width).toBe(16);
    expect(bodyQuad.lutRow).toBe(new HumanPaletteRow().row(palettedSheet, item));
    expect(headQuad.lutRow).toBe(bodyQuad.lutRow + HUMAN_HEAD_ROW_OFFSET);
    expect(pe.container.children).toEqual([bodyQuad, headQuad]);
  });
});

it("reads a settler's own palettes once the sheet took his people's look, though his item holds", () => {
  const FRANK = 2;
  const lut = syntheticHumanLut();
  const base = sheet.characters;
  if (base === undefined) throw new Error('the sheet has no characters');
  const byTribe: Record<number, NonNullable<SpriteSheet['characters']>> = {};
  const growth = { revision: 0 };
  const growing: SpriteSheet = { ...sheet, palette: lut, characters: { ...base, byTribe }, growth };
  const frank: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, tribe: FRANK };
  // Another human holds the first row, so a row of 0 means none.
  new HumanPaletteRow().row(growing, { ...frank, ref: 2 });
  const row = new HumanPaletteRow();
  expect(row.row(growing, frank)).toBeGreaterThan(0);
  // His people's body is a baked atlas, which reads no palette row.
  byTribe[FRANK] = { byJob: {}, default: { ...base.default, indexed: false } };
  growth.revision++;
  expect(row.row(growing, frank)).toBe(0);
});

describe('LayerBinder - an animal settler is never paletted, even with the LUT loaded', () => {
  // The species atlases are baked recolours: reading them through the human palette LUT would treat
  // pixel colours as palette indices. The class is decided at creation and rechecked each frame.
  const ANIMAL_TRIBE = 8;
  const palettedSheet: SpriteSheet = {
    ...sheet,
    characters: {
      byJob: {},
      default: { body: { source, atlas }, binding: { idle: BODY_BOB } },
      animals: {
        byTribe: { [ANIMAL_TRIBE]: { body: { source, atlas }, binding: { idle: BODY_BOB } } },
        tribes: new Set([ANIMAL_TRIBE]),
      },
    },
    palette: syntheticHumanLut(),
  };
  const item = (tribe: number): DrawItem => ({ kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, tribe });

  it('creates a human settler paletted and an animal settler plain', () => {
    const binder = new LayerBinder(new TextureCache(), palettedSheet);
    expect(binder.create('settler', item(0)).paletted).toBe(true);
    expect(binder.create('settler', item(ANIMAL_TRIBE)).paletted).toBe(false);
  });

  const MONSTER_TRIBE = 5;
  const HUMAN_FORM_JOB = 31;
  const ANIMAL_FORM_JOB = 35;
  const monsterSheet: SpriteSheet = {
    ...palettedSheet,
    characters: {
      byJob: {},
      default: { body: { source, atlas }, binding: { idle: BODY_BOB } },
      byTribe: {
        [MONSTER_TRIBE]: {
          byJob: {
            [ANIMAL_FORM_JOB]: { body: { source, atlas }, binding: { idle: BODY_BOB }, indexed: false },
          },
          default: { body: { source, atlas }, binding: { idle: BODY_BOB } },
        },
      },
    },
  };

  it('keeps a monster job with a baked animal body plain', () => {
    const binder = new LayerBinder(new TextureCache(), monsterSheet);
    const monster = (jobType: number): DrawItem => ({ ...item(MONSTER_TRIBE), jobType });
    expect(binder.create('settler', monster(ANIMAL_FORM_JOB)).paletted).toBe(false);
    expect(binder.create('settler', monster(HUMAN_FORM_JOB)).paletted).toBe(true);
    expect(settlerPalette(monsterSheet, monster(ANIMAL_FORM_JOB))).toBeUndefined();
    expect(settlerPalette(monsterSheet, monster(HUMAN_FORM_JOB))).toBe(monsterSheet.palette);
    expect(settlerPalette(palettedSheet, item(ANIMAL_TRIBE))).toBeUndefined();
  });

  it('re-mints a settler whose job moves its look between an indexed and a baked atlas', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), monsterSheet);
    const drawAs = (jobType: number): Container => {
      pool.reconcile(
        poolFrame(snapshotOf([entity(1, 0, 0, { Settler: { tribe: MONSTER_TRIBE, jobType } })])),
      );
      expect(layer.children).toHaveLength(1);
      return layer.children[0] as Container;
    };
    const human = drawAs(HUMAN_FORM_JOB);
    expect(human.children.some((c) => c instanceof PalettedQuad)).toBe(true);
    const animal = drawAs(ANIMAL_FORM_JOB);
    expect(animal).not.toBe(human);
    expect(animal.children.length).toBeGreaterThan(0);
    for (const spr of animal.children) expect(spr).toBeInstanceOf(Sprite);
    const again = drawAs(HUMAN_FORM_JOB);
    expect(again).not.toBe(animal);
    expect(again.children.some((c) => c instanceof PalettedQuad)).toBe(true);
    // An unchanged look keeps its pooled sprites.
    expect(drawAs(HUMAN_FORM_JOB)).toBe(again);
  });
});

describe('SpritePool - an id that comes to name an entity of another kind', () => {
  // A match never hands an id out again, but an editor world built anew does: the entity drawn under
  // one id turns from a house into a person, or back.
  const HOUSE_TYPE = 13;
  const houses = new TextureSource({ width: 64, height: 64 });
  const mixedSheet: SpriteSheet = {
    ...sheet,
    bindings: {
      ...sheet.bindings,
      building: lookBinding({}, { default: { layer: 'houses', bob: BODY_BOB } }),
    },
    families: { houses: { source: houses, atlas } },
    palette: syntheticHumanLut(),
  };
  const house = entity(1, 0, 0, { Building: { buildingType: HOUSE_TYPE, built: ONE } });
  const person = entity(1, 0, 0, { Settler: { tribe: 0 } });
  const drawAs = (pool: SpritePool, layer: Container, standing: typeof house) => {
    pool.reconcile(poolFrame(snapshotOf([standing])));
    expect(layer.children).toHaveLength(1);
    const drawn = (layer.children[0] as Container).children.filter((child) => child.visible);
    expect(drawn.length).toBeGreaterThan(0);
    return drawn;
  };

  it('draws a person through the palette LUT where a house stood', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), mixedSheet);
    for (const spr of drawAs(pool, layer, house)) expect(spr).not.toBeInstanceOf(PalettedQuad);
    // On a house's plain sprites the indexed body would read no palette: a black silhouette.
    for (const spr of drawAs(pool, layer, person)) expect(spr).toBeInstanceOf(PalettedQuad);
  });

  it('draws a house on plain sprites where a person stood', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), mixedSheet);
    for (const spr of drawAs(pool, layer, person)) expect(spr).toBeInstanceOf(PalettedQuad);
    // On a person's quads the house would read the person's palette row: speckled in its colours.
    for (const spr of drawAs(pool, layer, house)) expect(spr).not.toBeInstanceOf(PalettedQuad);
  });
});

describe("LayerBinder - a hero glow binds under the body on its owner's team row", () => {
  const ARMOR = 9;
  const PLAYER = 0;
  const lut = syntheticHumanLut(new Map([[ARMOR, 1]]));
  const frame = { x: 0, y: 0, width: 16, height: 32, offsetX: -8, offsetY: -32 };
  const body: ResolvedLayer = { source, frame, scale: 1 };
  const glow: ResolvedLayer = { source, frame, scale: 1, dx: -6, dy: 0, boundsExempt: true, glow: 0.25 };
  const armored: DrawItem = {
    kind: 'settler',
    ref: 1,
    x: 0,
    y: 0,
    depth: 0,
    tribe: 0,
    player: PLAYER,
    armorGood: ARMOR,
  };
  const bindFrame: BindFrame = { camera: CAMERA, screenW: 800, screenH: 600 };
  const quadAt = (pe: ReturnType<typeof createPooled>, i: number): PalettedQuad => {
    const spr = pe.sprites[i];
    if (!(spr instanceof PalettedQuad)) throw new Error(`slot ${i} must hold a PalettedQuad`);
    return spr;
  };

  it('reads the unrolled team row despite armor, fades by its opacity and keeps the body box', () => {
    const binder = new LayerBinder(new TextureCache(), { ...sheet, palette: lut });
    const pe = createPooled('settler', lut);

    binder.bind(pe, armored, [glow, body], bindFrame, 1);

    const halo = quadAt(pe, 0);
    const drawn = quadAt(pe, 1);
    expect([halo.glow, halo.alpha, halo.lutRow]).toEqual([true, 0.25, lut.glowRow(PLAYER)]);
    expect([drawn.glow, drawn.alpha]).toEqual([false, 1]);
    expect(drawn.lutRow).not.toBe(halo.lutRow); // the armored body reads its own composed row
    expect(pe.bounds.maxX - pe.bounds.minX).toBe(frame.width); // the halo's offset copy is off the box
  });
});

describe('LayerBinder - a fog ghost casts no shadow', () => {
  const bodyLayer: ResolvedLayer = {
    source,
    frame: { x: 0, y: 0, width: 16, height: 32, offsetX: -8, offsetY: -32 },
    scale: 1,
  };
  const shadowLayer: ResolvedLayer = {
    source,
    frame: { x: 16, y: 0, width: 24, height: 8, offsetX: -12, offsetY: -6 },
    scale: 1,
    boundsExempt: true,
    shadow: true,
  };
  /** The shade that sinks the foot into the ground, which the cache grounds to its own texture. */
  const footShade: ResolvedLayer = { ...shadowLayer, groundFoot: 'shade' };
  const SHADE_WIDTH = 12;
  class GroundingCache extends TextureCache {
    override groundedPart(): Texture {
      return new Texture({ source, frame: new Rectangle(0, 0, SHADE_WIDTH, 4) });
    }
  }
  const house: DrawItem = { kind: 'building', ref: 1, x: 0, y: 0, depth: 0 };
  const bindFrame: BindFrame = { camera: CAMERA, screenW: 800, screenH: 600 };
  const drawnWidths = (pe: ReturnType<typeof createPooled>): number[] =>
    pe.sprites.filter((s) => s.alpha > 0).map((s) => s.width);

  it('drops the silhouette of a remembered building and draws it again once the house is watched', () => {
    const binder = new LayerBinder(new GroundingCache(), sheet);
    const pe = createPooled('building', undefined);
    const layers = [shadowLayer, footShade, bodyLayer];

    binder.bind(pe, { ...house, ghost: true }, layers, bindFrame, 1);
    expect(drawnWidths(pe)).toEqual([SHADE_WIDTH, 16]); // the foot stays in the ground

    binder.bind(pe, house, layers, bindFrame, 1);
    expect(drawnWidths(pe)).toEqual([24, SHADE_WIDTH, 16]);
  });
});

describe('LayerBinder - a vehicle yard site rises as its vehicle, a ship through the vehicle LUT', () => {
  const SHIP_YARD = 44;
  const SHIP = 3;
  const TRIBE = 1;
  const OWNER = 3;
  const HULL_BOB = 7;
  const HULL_HEIGHT = 32;
  const lut = { source: new TextureSource({ width: 256, height: 4 }), colours: 4 };
  const indexed = new TextureSource({ width: 64, height: 64 });
  const hull = {
    layer: 'ship',
    idle: { start: 0, frameLists: [[HULL_BOB]], loop: true },
    indexed: true,
  } as const;
  const shipSheet: SpriteSheet = {
    ...sheet,
    vehiclePalette: lut,
    families: {
      ship: {
        source: indexed,
        atlas: {
          width: 64,
          height: 64,
          frames: new Map([
            [HULL_BOB, { x: 0, y: 0, width: 16, height: HULL_HEIGHT, offsetX: -8, offsetY: -32 }],
          ]),
        },
      },
    },
    bindings: {
      ...sheet.bindings,
      vehicle: {
        byTribe: { [TRIBE]: { [SHIP]: hull } },
        fallbackTribe: TRIBE,
        vehicleYards: { vehicleByHouse: { [SHIP_YARD]: SHIP }, facing: 0 },
      },
    },
  };
  const site = (builtPct: number): DrawItem => ({
    kind: 'building',
    ref: 1,
    x: 0,
    y: 0,
    depth: 0,
    tribe: TRIBE,
    typeId: SHIP_YARD,
    builtPct,
    player: OWNER,
  });

  it('pools only a ship yard site paletted, on the vehicle LUT', () => {
    const binder = new LayerBinder(new TextureCache(), shipSheet);
    const pe = binder.create('building', site(25));
    expect(pe.paletted && pe.palette).toBe(lut);
    expect(binder.create('building', { ...site(25), typeId: SHIP_YARD + 1 }).paletted).toBe(false);
  });

  it("binds a cart yard site's whole cart for its outline, and none for the paletted ship", () => {
    const cartSheet: SpriteSheet = {
      ...shipSheet,
      bindings: {
        ...shipSheet.bindings,
        vehicle: {
          byTribe: { [TRIBE]: { [SHIP]: { layer: hull.layer, idle: hull.idle } } },
          fallbackTribe: TRIBE,
          vehicleYards: { vehicleByHouse: { [SHIP_YARD]: SHIP }, facing: 0 },
        },
      },
    };
    const outlined = (on: SpriteSheet): boolean[] => {
      const out = new LayerBuffer();
      expect(pushVehicleYardSiteLayers(out, on, site(25))).toBe(true);
      return out.finish().map((layer) => layer.outlineOnly === true);
    };
    expect(outlined(cartSheet)).toEqual([true, false, false]);
    expect(outlined(shipSheet)).toEqual([false, false]);
  });

  it("draws a scene-built site on its owner's row", () => {
    const HALF_BUILT = 1 << 15; // half of the sim's fixed-point one
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), shipSheet);
    const yard = entity(1, 0, 0, {
      Building: { buildingType: SHIP_YARD, look: TRIBE, built: HALF_BUILT, level: 0 },
      UnderConstruction: { labor: HALF_BUILT },
      Owner: { player: OWNER },
    });

    pool.reconcile(poolFrame(snapshotOf([yard])));

    const quad = (layer.children[0] as Container).children.find((c) => c instanceof PalettedQuad);
    if (!(quad instanceof PalettedQuad)) throw new Error('a ship yard site must bind a PalettedQuad');
    expect(quad.lutRow).toBe(OWNER);
  });
});
