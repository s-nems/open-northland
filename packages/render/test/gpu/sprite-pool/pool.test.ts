import type { WorldSnapshot } from '@open-northland/sim';
import { Container, Sprite, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { type Camera, ONE, tileToScreen, type Viewport } from '../../../src/data/projection/index.js';
import type { ByJobTable } from '../../../src/data/sprites/settler-bindings.js';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { SelectionGraphics } from '../../../src/gpu/selection/sprite-effect.js';
import type { TargetTone } from '../../../src/gpu/selection/style.js';
import { type PoolFrame, SpritePool } from '../../../src/gpu/sprite-pool/index.js';
import { SNAP_DISTANCE } from '../../../src/gpu/sprite-pool/presentation/motion.js';
import type { SettlerCharacter, SpriteSheet } from '../../../src/gpu/textures/sprite-sheet.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import type { LookArt } from '../../../src/index.js';
import { entity, lookBinding, shotAt, snapshotOf } from '../../support/fixtures.js';

/**
 * The detach and paletted-placement passes iterate the pool's `attached` set, so the layer's child count
 * is that per-frame scan domain while `stats().pooled` is the whole pool. `sheet: undefined` draws every
 * entity as the placeholder marker, so these specs need no atlas.
 */

const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const CAMERA: Camera = { offsetX: 0, offsetY: 0 };

/** `Building` + `Position` is all the scene collector needs to classify a building. */
function building(id: number, col: number, row: number): ReturnType<typeof entity> {
  return entity(id, col, row, { Building: {} });
}

function poolFrame(snapshot: WorldSnapshot, viewport: Viewport): PoolFrame {
  return {
    snapshot,
    viewport,
    tick: 0,
    camera: CAMERA,
    screenW: 800,
    screenH: 600,
    elevation: FLAT,
    alpha: 1,
  };
}

// Three buildings in one column, ten rows apart, so a viewport picks a subset by screen y. The boxes are
// derived from the projected positions rather than assuming the row pitch.
const ROWS = [0, 10, 20];
const BUILDINGS = ROWS.map((row, i) => building(i + 1, 0, row));
const POS = ROWS.map((row) => tileToScreen(0, row));
const MARGIN = 50; // < half the row-group gap, so a one-row box excludes its neighbours
function nth<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) throw new Error(`missing item ${index}`);
  return value;
}
const FRAMES_ALL: Viewport = {
  minX: Math.min(...POS.map((p) => p.x)) - MARGIN,
  maxX: Math.max(...POS.map((p) => p.x)) + MARGIN,
  minY: Math.min(...POS.map((p) => p.y)) - MARGIN,
  maxY: Math.max(...POS.map((p) => p.y)) + MARGIN,
};
const FRAMES_FIRST: Viewport = {
  minX: nth(POS, 0).x - MARGIN,
  maxX: nth(POS, 0).x + MARGIN,
  minY: nth(POS, 0).y - MARGIN,
  maxY: nth(POS, 0).y + MARGIN,
};
// Frames every entity whatever its tile, so a generated pool attaches without hand-fitting a box to it.
const FRAMES_EVERYTHING: Viewport = { minX: -1e9, maxX: 1e9, minY: -1e9, maxY: 1e9 };
/** Frames nothing any spec places, so an entity stays live and pooled while it is not drawn. */
const FRAMES_NOTHING: Viewport = { minX: 1e9, maxX: 1e9 + 1, minY: 1e9, maxY: 1e9 + 1 };

describe('SpritePool - reconcile scans track the screen, not the pool', () => {
  it('attaches only the visible entities and keeps culled ones pooled', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_ALL));
    expect(layer.children.length).toBe(3);
    expect(pool.stats().pooled).toBe(3);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_FIRST));
    expect(layer.children.length).toBe(1);
    expect(pool.stats().pooled).toBe(3);
  });

  it('re-attaches a culled entity when it scrolls back into view (never re-mints it)', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_ALL));
    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_FIRST));
    expect(layer.children.length).toBe(1);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_ALL));
    expect(layer.children.length).toBe(3);
    expect(pool.stats().pooled).toBe(3);
  });

  it('detaches a dead entity immediately, reaps it within the budget, and keeps a culled-but-live one', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_ALL));
    expect(layer.children.length).toBe(3);
    expect(pool.stats().pooled).toBe(3);

    // Building 2 leaves the snapshot; building 3 stays live but culled.
    const survivors = snapshotOf([nth(BUILDINGS, 0), nth(BUILDINGS, 2)]);
    pool.reconcile(poolFrame(survivors, FRAMES_FIRST));
    expect(layer.children.length).toBe(1);
    // Three entries fit inside one reap budget, so the dead entity is freed the same frame while the
    // culled-but-live building 3 is kept.
    expect(pool.stats().pooled).toBe(2);
  });

  // Kill `n` live buildings at once and drive the reap to completion, reporting how many were freed on
  // the first dead frame and how many frames the whole pool took to drain.
  function reapDrain(n: number): { firstSlice: number; framesToDrain: number } {
    const pool = new SpritePool(new Container(), new TextureCache(), undefined);
    const live = Array.from({ length: n }, (_, i) => building(i + 1, i, 0));
    pool.reconcile(poolFrame(snapshotOf(live), FRAMES_EVERYTHING));
    expect(pool.stats().pooled).toBe(n);

    const dead = snapshotOf([]);
    pool.reconcile(poolFrame(dead, FRAMES_EVERYTHING));
    const firstSlice = n - pool.stats().pooled;
    let framesToDrain = 1;
    while (pool.stats().pooled > 0) {
      if (framesToDrain > n + 2) throw new Error('reap never drained the pool'); // a stuck cursor would hang
      pool.reconcile(poolFrame(dead, FRAMES_EVERYTHING));
      framesToDrain++;
    }
    return { firstSlice, framesToDrain };
  }

  it('reaps a bounded slice per frame, so the per-frame reap is O(1), not O(pooled)', () => {
    const small = reapDrain(64);
    const large = reapDrain(256);

    // A full sweep would free 64 vs 256 here.
    expect(large.firstSlice).toBe(small.firstSlice);
    expect(small.firstSlice).toBeGreaterThan(0);
    expect(small.firstSlice).toBeLessThan(64);
    // A bigger pool trades latency, not per-frame cost: ⌈pooled / budget⌉ frames to drain.
    expect(large.framesToDrain).toBeGreaterThan(small.framesToDrain);
  });

  it('destroy() frees the pool and detaches everything', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile(poolFrame(snapshotOf(BUILDINGS), FRAMES_ALL));
    pool.destroy();
    expect(pool.stats().pooled).toBe(0);
    expect(layer.children.length).toBe(0);
  });
});

/** `Settler` + `Position` is all the scene collector needs to classify a settler. */
function settler(
  id: number,
  col: number,
  row: number,
  extra: Record<string, unknown> = {},
): ReturnType<typeof entity> {
  return entity(id, col, row, { Settler: { tribe: 0 }, ...extra });
}

/** A shot in flight resting on `(col, row)`. */
function projectile(id: number, col: number, row: number): ReturnType<typeof entity> {
  return shotAt(id, col, row);
}

function anchorAt(pool: SpritePool, ref: number): { x: number; y: number } {
  const anchor = pool.anchorOf(ref);
  if (anchor === undefined) throw new Error(`entity ${ref} was not drawn this frame`);
  return anchor;
}

function firstPlaceholderRotation(layer: Container): number {
  const entityContainer = layer.children[0];
  if (!(entityContainer instanceof Container)) throw new Error('projectile container was not drawn');
  const placeholder = entityContainer.children[0];
  if (placeholder === undefined) throw new Error('projectile placeholder was not drawn');
  return placeholder.rotation;
}

/** A one-look sheet: every settler draws a 16x32 body standing on its feet. */
const SETTLER_BODY = 1;
const settlerSheet: SpriteSheet = {
  source: new TextureSource({ width: 64, height: 64 }),
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: { settler: SETTLER_BODY, resource: 1, building: 1 },
  characters: {
    byJob: {},
    default: {
      body: {
        source: new TextureSource({ width: 64, height: 64 }),
        atlas: {
          width: 32,
          height: 32,
          frames: new Map([[SETTLER_BODY, { x: 0, y: 0, width: 16, height: 32, offsetX: -8, offsetY: -32 }]]),
        },
      },
      binding: { idle: SETTLER_BODY },
    },
  },
};

describe('SpritePool - entities off the screen', () => {
  // The screen is 800x600 from the origin. Row 16 stands just under its bottom edge, close enough for the
  // body to rise into view; row 26 stands hundreds of px lower, inside the scene's box but beyond reach.
  const NEAR = settler(1, 2, 16);
  const FAR = settler(2, 4, 26);
  const OTHER = settler(3, 1, 1);

  it('leaves a settler whose drawing cannot reach the screen detached and out of the drawn items', () => {
    expect(tileToScreen(2, 16).y).toBeGreaterThan(600);
    expect(tileToScreen(2, 16).y).toBeLessThan(600 + 32);
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), settlerSheet);
    pool.reconcile(poolFrame(snapshotOf([NEAR, FAR]), FRAMES_EVERYTHING));
    expect(pool.anchorOf(1)).toBeDefined();
    expect(pool.anchorOf(2)).toBeUndefined();
    expect(layer.children.length).toBe(1);
    expect(pool.drawnItems().map((item) => item.ref)).toEqual([1]);
  });

  it("measures again how far a settler reaches once the sheet took another people's taller look", () => {
    const PEOPLE = 3;
    /** Tall enough for a body standing hundreds of px under the screen to rise into it. */
    const TALL = 600;
    const far = settler(2, 4, 26, { Settler: { tribe: PEOPLE } });
    const byTribe: Record<number, ByJobTable<SettlerCharacter>> = {};
    const characters = settlerSheet.characters;
    if (characters === undefined) throw new Error('no characters');
    const sheet: SpriteSheet = { ...settlerSheet, characters: { ...characters, byTribe } };
    const pool = new SpritePool(new Container(), new TextureCache(), sheet);
    pool.reconcile(poolFrame(snapshotOf([far]), FRAMES_EVERYTHING));
    expect(pool.anchorOf(2)).toBeUndefined();
    const tall = { x: 0, y: 0, width: 16, height: TALL, offsetX: -8, offsetY: -TALL };
    const body = {
      source: new TextureSource({ width: 64, height: TALL }),
      atlas: { width: 32, height: TALL, frames: new Map([[SETTLER_BODY, tall]]) },
    };
    byTribe[PEOPLE] = { byJob: {}, default: { body, binding: { idle: SETTLER_BODY } } };
    pool.sheetGrew();
    pool.reconcile({ ...poolFrame(snapshotOf([far], 2), FRAMES_EVERYTHING), tick: 1 });
    expect(pool.anchorOf(2)).toBeDefined();
  });

  it('culls a settler lifted above the top edge though its unlifted anchor is on screen', () => {
    // A hill lifts everyone 300 px: the anchor of row 2 stands on screen, its drawn body far above it.
    const HILL: ElevationField = { maxLift: 300, liftAt: () => 300, liftAtNode: () => 300 };
    const onHill = settler(5, 2, 2);
    expect(tileToScreen(2, 2).y).toBeGreaterThan(0);
    const pool = new SpritePool(new Container(), new TextureCache(), settlerSheet);
    pool.reconcile({ ...poolFrame(snapshotOf([onHill]), FRAMES_EVERYTHING), elevation: HILL });
    expect(pool.anchorOf(5)).toBeUndefined();
    // Nothing a picker reads offers it: its fallback box would sit on screen where it draws nothing.
    expect(pool.drawnItems()).toEqual([]);
  });

  it('keeps the settlers a portrait inset framed last frame, and every settler before it framed', () => {
    const LOST = settler(4, 20, 26);
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), settlerSheet);
    const frame = { ...poolFrame(snapshotOf([NEAR, FAR, OTHER, LOST]), FRAMES_EVERYTHING), portraitRef: 3 };
    pool.reconcile(frame);
    expect(pool.anchorOf(4)).toBeDefined();
    // An inset of 100x100 px at zoom 1 centred on the far settler.
    const far = tileToScreen(4, 26);
    const inset = { camera: { offsetX: 50 - far.x, offsetY: 50 - far.y, scale: 1 }, width: 100, height: 100 };
    const main = { camera: CAMERA, width: 800, height: 600 };
    pool.portraitPass([3], inset, main, () => {});
    pool.reconcile({ ...frame, snapshot: snapshotOf([NEAR, FAR, OTHER, LOST], 2), tick: 1 });
    expect(pool.anchorOf(2)).toBeDefined();
    expect(pool.anchorOf(4)).toBeUndefined();
  });
});

/**
 * A pooled entity keeps its motion track while it is not drawn (indoors, fogged, culled), so the pool
 * must reset the track at re-entry without disturbing anything drawn continuously. An arrow is the
 * subject because it is the kind whose drawn anchor still shows the difference: a walker draws its tick
 * anchor either way, and an arrow's own snap band is infinite, so only this reset can catch its gap.
 */
describe('SpritePool - motion track across a gap in the draw list', () => {
  it('snaps an arrow re-entering the draw set instead of gliding from its stale anchor', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    // A first sighting snaps, so this is the anchor it leaves the screen on.
    pool.reconcile({ ...poolFrame(snapshotOf([projectile(1, 0, 0)]), FRAMES_EVERYTHING), tick: 0 });
    const left = anchorAt(pool, 1);

    // Three frames off-screen: not drawn, but pooled, so the track goes stale where it stood.
    for (let tick = 1; tick <= 3; tick++) {
      pool.reconcile({ ...poolFrame(snapshotOf([projectile(1, 0, 1)]), FRAMES_NOTHING), tick });
      expect(pool.anchorOf(1)).toBeUndefined();
    }
    expect(pool.stats().pooled).toBe(1); // a re-mint would snap for the wrong reason

    // Back in view one tile on. Arrow 2 is the oracle: first sighted here, so it snaps onto this tile's
    // anchor.
    pool.reconcile({
      ...poolFrame(snapshotOf([projectile(1, 0, 1), projectile(2, 0, 1)]), FRAMES_EVERYTHING),
      tick: 4,
      alpha: 0.5, // mid-tick: a track resumed from the old anchor would draw halfway back toward it
    });
    const returned = anchorAt(pool, 1);
    expect(returned).not.toEqual(left); // it did move - the assertion below is not vacuous
    expect(returned).toEqual(anchorAt(pool, 2));
  });

  it('interpolates an arrow drawn on consecutive frames - the reset must not fire on every frame', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile({ ...poolFrame(snapshotOf([projectile(1, 0, 0)]), FRAMES_EVERYTHING), tick: 0 });
    const from = anchorAt(pool, 1);

    // Drawn again the next frame, one tile on. Arrow 2 is first sighted here, so it marks the
    // destination anchor.
    pool.reconcile({
      ...poolFrame(snapshotOf([projectile(1, 0, 1), projectile(2, 0, 1)]), FRAMES_EVERYTHING),
      tick: 1,
      alpha: 0.5,
    });
    const to = anchorAt(pool, 2);
    // Hoisting the `lastSeen` stamp above the reset would make every entity read as re-entering, snap
    // every frame, and kill inter-tick interpolation silently.
    expect(anchorAt(pool, 1)).toEqual({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  });
});

/** A world built anew from changed documents, as the editor's after an edit, numbers its entities again:
 *  one id may name another entity than it named in the world before. */
describe('SpritePool - a world built anew', () => {
  it('draws an id that names another entity where that one stands from the first frame', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    pool.reconcile({ ...poolFrame(snapshotOf([building(1, 0, 0)]), FRAMES_EVERYTHING), tick: 0 });
    const before = anchorAt(pool, 1);

    pool.worldReplaced();
    // Building 2 is the oracle: first sighted on the tile id 1 now names.
    pool.reconcile({
      ...poolFrame(snapshotOf([building(1, 0, 1), building(2, 0, 1)]), FRAMES_EVERYTHING),
      tick: 1,
      alpha: 0.5, // mid-tick: a track carried over would draw halfway from the old wall post
    });
    expect(anchorAt(pool, 1)).not.toEqual(before);
    expect(anchorAt(pool, 1)).toEqual(anchorAt(pool, 2));
  });

  it('keeps drawing an entity that stands where it stood with the sprite it had', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    pool.reconcile({ ...poolFrame(snapshotOf([building(1, 0, 0)]), FRAMES_EVERYTHING), tick: 0 });
    const drawn = layer.children[0];

    pool.worldReplaced();
    pool.reconcile({ ...poolFrame(snapshotOf([building(1, 0, 0)]), FRAMES_EVERYTHING), tick: 1 });
    expect(layer.children[0]).toBe(drawn);
  });
});

/**
 * Every kind shares one `presentPooled` path, so only the pool proves a projectile's track is born under
 * the projectile band; `motion.test.ts` owns what the bands themselves do.
 */
describe('SpritePool - a projectile glides across a catch-up frame', () => {
  const CATCH_UP_TICKS = 3;
  const TILES_FLOWN = 3; // a tile a tick, the pace of a bow shot

  it('interpolates travel wider than the snap band every other kind is born under', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);

    pool.reconcile({
      ...poolFrame(snapshotOf([projectile(1, 0, 0)]), FRAMES_EVERYTHING),
      tick: 0,
    });
    const from = anchorAt(pool, 1);

    // Several ticks land in this one frame - the catch-up case the policy exists for. Projectile 2 is
    // first sighted at the destination, so its anchor marks where the travel ends.
    pool.reconcile({
      ...poolFrame(
        snapshotOf([projectile(1, TILES_FLOWN, 0), projectile(2, TILES_FLOWN, 0)]),
        FRAMES_EVERYTHING,
      ),
      tick: CATCH_UP_TICKS,
      alpha: 0.5,
    });
    const to = anchorAt(pool, 2);
    expect(Math.abs(to.x - from.x)).toBeGreaterThan(SNAP_DISTANCE); // travel the default band rejects
    expect(anchorAt(pool, 1)).toEqual({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  });
});

describe('SpritePool - a projectile turns between tick anchors', () => {
  function arcingProjectile(id: number, col: number): ReturnType<typeof entity> {
    return shotAt(id, col, 0, {
      target: 99,
      source: 3,
      damage: 34,
      speed: 8,
      munitionType: 1,
      originX: 0,
      originY: 0,
      aimX: 2 * ONE,
      aimY: 0,
    });
  }

  it('binds the angle at the same frame fraction as the flying anchor', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    pool.reconcile({ ...poolFrame(snapshotOf([arcingProjectile(1, 0)]), FRAMES_EVERYTHING), tick: 0 });
    const launchRotation = firstPlaceholderRotation(layer);
    expect(launchRotation).toBeLessThan(0); // the first half of the lob points uphill
    const apexLayer = new Container();
    new SpritePool(apexLayer, new TextureCache(), undefined).reconcile({
      ...poolFrame(snapshotOf([arcingProjectile(1, 1)]), FRAMES_EVERYTHING),
      tick: 0,
    });
    const apexRotation = firstPlaceholderRotation(apexLayer);

    pool.reconcile({
      ...poolFrame(snapshotOf([arcingProjectile(1, 1)]), FRAMES_EVERYTHING),
      tick: 1,
      alpha: 0.5,
    });
    // Midway through the visual tick the angle must be halfway to the apex tangent, rather than snapping
    // to it while its position and lift are still interpolating.
    expect(firstPlaceholderRotation(layer)).toBeCloseTo((launchRotation + apexRotation) / 2);
  });
});

/**
 * A gait-clocked body steps once per tick so its position moves in the same step its pose does, which
 * is settlers and the wildlife sharing their kind. A projectile has no pose to step with, so stepping
 * one would only quantize an ordinary flight to the tick rate.
 */
describe('SpritePool - a walker steps where an arrow glides', () => {
  it('draws a walker on the tick anchor mid-tick while an arrow sits half way', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const start = [settler(1, 0, 0), projectile(2, 0, 0)];

    pool.reconcile({ ...poolFrame(snapshotOf(start), FRAMES_EVERYTHING), tick: 0 });
    const from = anchorAt(pool, 1);
    const shotFrom = anchorAt(pool, 2);

    // Settler 3 and shot 4 are first sighted at the destination, so their anchors mark where the tick ends.
    pool.reconcile({
      ...poolFrame(
        snapshotOf([settler(1, 0, 1), projectile(2, 0, 1), settler(3, 0, 1), projectile(4, 0, 1)]),
        FRAMES_EVERYTHING,
      ),
      tick: 1,
      alpha: 0.5,
    });
    const to = anchorAt(pool, 3);
    const shotTo = anchorAt(pool, 4);
    expect(to).not.toEqual(from); // a still tick would draw both at one place and prove nothing
    expect(anchorAt(pool, 1)).toEqual(to);
    expect(anchorAt(pool, 2)).toEqual({ x: (shotFrom.x + shotTo.x) / 2, y: (shotFrom.y + shotTo.y) / 2 });
  });
});

describe('SpritePool - details-panel portrait subject visibility', () => {
  // Any camera framings do: these specs are about visibility pairing, not placement.
  const INSET = { camera: CAMERA, width: 64, height: 64 };
  const MAIN = { camera: CAMERA, width: 800, height: 600 };

  function hiddenSubject(layer: Container): Container {
    const hidden = layer.children.filter((c) => !c.visible);
    expect(hidden).toHaveLength(1);
    const subject = hidden[0];
    if (subject === undefined) throw new Error('no force-hidden subject on the layer');
    return subject;
  }

  it('force-draws an off-screen subject hidden on the main map; the pass reveals it only for its render', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const onScreen = building(1, 0, 0);
    const subject = settler(2, 0, 20); // far off-screen relative to FRAMES_FIRST

    pool.reconcile({ ...poolFrame(snapshotOf([onScreen, subject]), FRAMES_FIRST), portraitRef: 2 });

    const subjectContainer = hiddenSubject(layer);
    pool.portraitPass([2], INSET, MAIN, (soloKeep) => {
      expect(soloKeep).toBeNull(); // off-screen but not indoor, so it renders with the world around it
      expect(subjectContainer.visible).toBe(true);
    });
    expect(subjectContainer.visible).toBe(false);
  });

  it('un-hides the subject when the portrait closes (next reconcile restores its visibility)', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const onScreen = building(1, 0, 0);
    const subject = settler(2, 0, 20);

    pool.reconcile({ ...poolFrame(snapshotOf([onScreen, subject]), FRAMES_FIRST), portraitRef: 2 });
    const subjectContainer = hiddenSubject(layer);

    // Without a portraitRef the subject is culled again, but reconcile restores the forced-hidden
    // visibility first, so it never stays invisible when it scrolls back.
    pool.reconcile(poolFrame(snapshotOf([onScreen, subject]), FRAMES_FIRST));
    expect(subjectContainer.visible).toBe(true);
    expect(layer.children.every((c) => c.visible)).toBe(true);
  });

  it('solos an indoor subject: siblings hide during its render only, then restore exactly', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const workplace = building(10, 0, 0);
    const other = settler(2, 0, 0);
    const subject = settler(1, 0, 0, { Resting: { at: 10 } }); // waiting inside its workplace

    pool.reconcile({ ...poolFrame(snapshotOf([workplace, other, subject]), FRAMES_ALL), portraitRef: 1 });
    const subjectContainer = hiddenSubject(layer);

    const before = layer.children.map((c) => c.visible);
    pool.portraitPass([1], INSET, MAIN, (soloKeep) => {
      expect(soloKeep).toBe(layer); // indoor: keep the sprite layer, blank the rest of the world
      for (const c of layer.children) expect(c.visible).toBe(c === subjectContainer);
    });
    expect(layer.children.map((c) => c.visible)).toEqual(before);
  });

  it("reveals only the pass's own subjects when several insets hold off-screen subjects", () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const onScreen = building(1, 0, 0);
    const settlerSubject = settler(2, 0, 20);
    const house = building(3, 0, 24);

    pool.reconcile({
      ...poolFrame(snapshotOf([onScreen, settlerSubject, house]), FRAMES_FIRST),
      portraitRef: 2,
      insetRefs: [3],
    });
    const hidden = layer.children.filter((c) => !c.visible);
    expect(hidden).toHaveLength(2);
    pool.portraitPass([3], INSET, MAIN, () => {
      expect(layer.children.filter((c) => !c.visible)).toHaveLength(1);
    });
    expect(layer.children.filter((c) => !c.visible)).toHaveLength(2);
  });

  it('restores the borrow when the render throws - no unit stays hidden, no sibling stays blanked', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const workplace = building(10, 0, 0);
    const other = settler(2, 0, 0);
    const subject = settler(1, 0, 0, { Resting: { at: 10 } });

    pool.reconcile({ ...poolFrame(snapshotOf([workplace, other, subject]), FRAMES_ALL), portraitRef: 1 });
    const before = layer.children.map((c) => c.visible);

    expect(() =>
      pool.portraitPass([1], INSET, MAIN, () => {
        throw new Error('render died');
      }),
    ).toThrow('render died');
    expect(layer.children.map((c) => c.visible)).toEqual(before);
  });
});

describe('SpritePool - briefing map view pass', () => {
  const MAIN = { camera: CAMERA, width: 800, height: 600 };
  const view = (snapshot: WorldSnapshot, solo?: number) => ({
    camera: CAMERA,
    width: 280,
    height: 220,
    snapshot,
    viewport: FRAMES_ALL,
    tick: 0,
    alpha: 1,
    elevation: FLAT,
    ...(solo !== undefined ? { solo } : {}),
  });

  it('borrows the entities the main frame culled, fogged ones included, for its render only', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const snapshot = snapshotOf(BUILDINGS);
    // The main frame shows the first building and fogs the last one's row.
    pool.reconcile({ ...poolFrame(snapshot, FRAMES_FIRST), fogVisible: (_x, y) => y < 20, fogEpoch: 1 });
    expect(layer.children).toHaveLength(1);

    let drawn = 0;
    pool.mapViewPass(view(snapshot), MAIN, (soloKeep) => {
      expect(soloKeep).toBeNull();
      drawn = layer.children.length;
    });
    expect(drawn).toBe(3);
    expect(layer.children).toHaveLength(1);
    // A borrowed entity stays unpickable on the main map.
    expect(pool.boundsOf(3)).toBeUndefined();
    expect(pool.boundsOf(1)).toBeDefined();
  });

  it('solos its subject over the sprite layer and restores every sibling after', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const snapshot = snapshotOf(BUILDINGS);
    pool.reconcile(poolFrame(snapshot, FRAMES_ALL));
    const before = layer.children.map((c) => c.visible);

    pool.mapViewPass(view(snapshot, 2), MAIN, (soloKeep) => {
      expect(soloKeep).toBe(layer);
      expect(layer.children.filter((c) => c.visible)).toHaveLength(1);
    });
    expect(layer.children.map((c) => c.visible)).toEqual(before);
  });

  it('skips the render of a solo subject that is gone, and undoes a borrow when the render throws', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), undefined);
    const snapshot = snapshotOf(BUILDINGS);
    pool.reconcile(poolFrame(snapshot, FRAMES_FIRST));
    let rendered = false;
    pool.mapViewPass(view(snapshot, 99), MAIN, () => {
      rendered = true;
    });
    expect(rendered).toBe(false);

    expect(() =>
      pool.mapViewPass(view(snapshot), MAIN, () => {
        throw new Error('render died');
      }),
    ).toThrow('render died');
    expect(layer.children).toHaveLength(1);
  });
});

it('keeps work flags outlined in amber for every style and clears them when their gatherer is deselected', () => {
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, undefined);
  const snapshot = snapshotOf([entity(2, 0, 0, { DeliveryFlag: {} })]);
  const frame = { ...poolFrame(snapshot, FRAMES_EVERYTHING), flagged: new Set([2]) };
  for (const selectionStyle of ['outline', 'pulse', 'ring-white', 'ring-green'] as const) {
    pool.reconcile({ ...frame, selectionStyle });
    const outline = layer.children[0]?.children[0];
    expect(outline?.children).toHaveLength(16);
    const edge = outline?.children[8];
    if (!(edge instanceof SelectionGraphics)) throw new Error('Missing flag outline');
    expect(edge.tint).toBe(0xffc020);
  }
  const flag = layer.children[0];
  const outline = flag?.children[0];
  pool.reconcile({ ...frame, selectionStyle: 'outline', flagged: new Set() });
  expect(outline?.destroyed).toBe(true);
  expect(flag?.children).toHaveLength(1);
  pool.destroy();
  textures.clear();
});

it('outlines the entity the frame names as hovered and clears it once the hover is gone', () => {
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, undefined);
  const snapshot = snapshotOf([nth(BUILDINGS, 0)]);
  pool.reconcile({ ...poolFrame(snapshot, FRAMES_EVERYTHING), hovered: 1 });
  const outline = layer.children[0]?.children[0];
  // Eight direction stamps per pass over the placeholder: the dark keyline, then the ivory core.
  expect(outline?.children).toHaveLength(16);
  const keyline = outline?.children[0];
  const core = outline?.children[8];
  if (!(keyline instanceof SelectionGraphics) || !(core instanceof SelectionGraphics))
    throw new Error('Missing hover outline');
  expect(keyline.tint).toBe(0x14211b);
  expect(core.tint).toBe(0xf2e8c9);
  const body = layer.children[0];
  pool.reconcile(poolFrame(snapshot, FRAMES_EVERYTHING));
  expect(outline?.destroyed).toBe(true);
  expect(body?.children).toHaveLength(1);
  pool.destroy();
  textures.clear();
});

it("outlines a pick's candidates in sky-blue, and leaves the refused and any other hovered entity plain", () => {
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, undefined);
  const snapshot = snapshotOf(BUILDINGS);
  const marks = new Map<number, TargetTone>([
    [1, 'candidate'],
    [2, 'refused'],
  ]);
  pool.reconcile({ ...poolFrame(snapshot, FRAMES_EVERYTHING), marks, hovered: 3 });
  const outlineOf = (index: number) =>
    layer.children[index]?.children.find((c) => c.constructor === Container);
  const core = outlineOf(0)?.children[8];
  if (!(core instanceof SelectionGraphics)) throw new Error('Missing candidate outline');
  expect(core.tint).toBe(0x7ee0ff);
  expect(outlineOf(1)).toBeUndefined();
  expect(outlineOf(2)).toBeUndefined();
  pool.destroy();
  textures.clear();
});

it('takes the hover outline to a held static between still frames, and moves it with the cursor', () => {
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, undefined);
  const snapshot = snapshotOf(BUILDINGS);
  const outlined = (index: number): boolean =>
    (layer.children[index]?.children ?? []).some((c) => c.constructor === Container);
  // Two identical frames leave every building held; the hover must still reach the held one.
  pool.reconcile(poolFrame(snapshot, FRAMES_EVERYTHING));
  pool.reconcile(poolFrame(snapshot, FRAMES_EVERYTHING));
  expect(outlined(1)).toBe(false);

  pool.reconcile({ ...poolFrame(snapshot, FRAMES_EVERYTHING), hovered: 2 });
  expect(outlined(1)).toBe(true);
  // The cursor resting on it keeps the outline through the still frames that follow.
  pool.reconcile({ ...poolFrame(snapshot, FRAMES_EVERYTHING), hovered: 2 });
  expect(outlined(1)).toBe(true);

  // Moving on clears the old target's outline and lights the new one the same frame.
  pool.reconcile({ ...poolFrame(snapshot, FRAMES_EVERYTHING), hovered: 3 });
  expect(outlined(1)).toBe(false);
  expect(outlined(2)).toBe(true);
  pool.destroy();
  textures.clear();
});

describe('SpritePool - a building whose look loads after it was drawn', () => {
  it("draws the look's art once the sheet grew, though the house's draw item and the frame hold", () => {
    const DEFAULT_BOB = 70;
    const WONDER_BOB = 12;
    const WONDER_LOOK = 9;
    const source = {} as TextureSource;
    const atlas = {
      width: 100,
      height: 10,
      frames: new Map([
        [DEFAULT_BOB, { x: 0, y: 0, width: 10, height: 10, offsetX: -5, offsetY: -10 }],
        [WONDER_BOB, { x: 20, y: 0, width: 10, height: 10, offsetX: -5, offsetY: -10 }],
      ]),
    };
    // The boot loaded no art of the wonder's look: it draws the default house.
    const binding = lookBinding({}, { default: { layer: 'houses', bob: DEFAULT_BOB } });
    const sheet: SpriteSheet = {
      source,
      atlas: { width: 0, height: 0, frames: new Map() },
      bindings: { settler: 1, resource: 1, building: binding },
      families: { houses: { source, atlas } },
    };
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), sheet);
    const wonder = entity(1, 2, 2, {
      Building: { buildingType: 1, look: WONDER_LOOK, built: ONE, level: 0 },
    });
    const snapshot = snapshotOf([wonder]);
    const frame = poolFrame(snapshot, FRAMES_EVERYTHING);
    // A fixture frame's atlas x tells its bob: the house's container holds the drawn sprites.
    const drawnX = (): number[] =>
      layer.children.flatMap((child) =>
        child instanceof Container
          ? child.children.flatMap((part) =>
              part instanceof Sprite && part.visible && part.texture !== Texture.EMPTY
                ? [part.texture.frame.x]
                : [],
            )
          : [],
      );
    pool.reconcile(frame);
    expect(drawnX()).toEqual([0]);
    const art: LookArt = { level: 0, stages: [{ bodies: [{ layer: 'houses', bob: WONDER_BOB }] }] };
    (binding.byLook as (LookArt | undefined)[])[WONDER_LOOK] = art;
    pool.sheetGrew();
    // The art lands while the game stands paused: the frame, its tick and the house's item all hold.
    pool.reconcile(frame);
    expect(drawnX()).toEqual([20]);
  });
});
