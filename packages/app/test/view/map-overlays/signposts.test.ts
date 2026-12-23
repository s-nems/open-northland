import { linkedPosts, overlayPostsWithin, signpostOverlayIndex } from '@open-northland/render/data';
import {
  components,
  FOG_MODE,
  FOG_STATE,
  type FogView,
  positionOfNode,
  type SignpostReachView,
  SnapshotMirror,
} from '@open-northland/sim';
import {
  createSignpostMapOverlay,
  exploredOverlayNode,
} from '@open-northland/world-view/map-overlays/signposts';
import { Container, Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createSceneSim, getScene } from '../../../src/scenes/index.js';

function post(id: number, hx: number, hy: number, links: number[] = [], player = 0): Ent {
  return { id, components: { Position: positionOfNode(hx, hy), Owner: { player }, Signpost: { links } } };
}

const VIEW = { minX: 0, minY: 0, maxX: 10, maxY: 20 };

describe('signpost map overlay', () => {
  it('pans retained geometry and never outlines the viewport cut through a covered area', () => {
    const parent = new Container();
    const reach: SignpostReachView = {
      key: 'fixed',
      player: 0,
      doors: new Map(),
      settlements: [],
      posts: [
        {
          id: 1,
          group: 1,
          area: {
            minX: 0,
            minY: 0,
            maxX: 199,
            maxY: 199,
            cells: new Uint8Array(200 * 200).fill(1),
          },
        },
      ],
    };
    const overlay = createSignpostMapOverlay(
      parent,
      { active: 'signposts' },
      { width: 100, height: 100 },
      undefined,
      () => reach,
    );
    const layer = parent.children[0];
    const field = layer?.children[0];
    if (!(field instanceof Graphics)) throw new Error('missing field');
    const clear = vi.spyOn(field, 'clear');
    const border = vi.spyOn(field, 'moveTo');
    const snapshot = snapshotOf([post(1, 60, 60)]);
    const screen = { width: 340, height: 190 };
    overlay.update(snapshot, { offsetX: -1700, offsetY: -1000, scale: 1 }, screen, 0, null);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(border).not.toHaveBeenCalled();
    overlay.update(snapshot, { offsetX: -1710, offsetY: -1010, scale: 1 }, screen, 0, null);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(layer?.position.x).toBe(-1710);
    expect(layer?.position.y).toBe(-1010);
    overlay.update(snapshot, { offsetX: -2300, offsetY: -1010, scale: 1 }, screen, 0, null);
    expect(clear).toHaveBeenCalledTimes(2);
    expect(border).not.toHaveBeenCalled();
    overlay.dispose();
    parent.destroy();
  });

  it('includes coverage from off-screen posts, excludes other owners and distant posts, and uses stored links', () => {
    const index = signpostOverlayIndex(
      snapshotOf([
        post(1, 0, 10, [2, 4, 99]),
        post(2, 35, 10, [1]),
        post(3, 45, 10),
        post(4, 4, 4, [], 1),
        post(5, 500, 500),
      ]),
    );
    const posts = overlayPostsWithin(index, 0, VIEW);
    expect(posts.map((p) => p.id).sort()).toEqual([1, 2, 3]);
    const first = posts.find((p) => p.id === 1);
    const isolated = posts.find((p) => p.id === 3);
    if (first === undefined || isolated === undefined) throw new Error('missing fixture post');
    expect(linkedPosts(index, first).map((p) => p.id)).toEqual([2]);
    expect(linkedPosts(index, isolated)).toEqual([]);
  });

  it('keeps its index through ordinary ticks and follows relocation, ownership, links and removal through deltas', () => {
    const scene = getScene('signposts');
    if (scene === undefined) throw new Error('missing scene');
    const sim = createSceneSim(scene);
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    const advance = () => {
      const delta = deltas.next();
      if (delta !== null) mirror.apply(delta);
      return signpostOverlayIndex(mirror.snapshot());
    };
    const index = advance();
    const revision = index.revision;
    sim.step();
    expect(advance()).toBe(index);
    expect(index.revision).toBe(revision);
    const entity = sim.world.query(components.Signpost).next().value;
    if (entity === undefined) throw new Error('missing signpost');
    sim.world.add(entity, components.Position, positionOfNode(200, 20));
    sim.world.add(entity, components.Owner, { player: 7 });
    sim.world.add(entity, components.Signpost, { links: [] });
    advance();
    expect(index.posts.get(entity)).toEqual({ id: entity, hx: 200, hy: 20, player: 7, links: [] });
    expect(
      overlayPostsWithin(index, 7, { minX: 195, minY: 20, maxX: 205, maxY: 20 }).map((p) => p.id),
    ).toContain(entity);
    expect(mirror.verifyIndexes()).toEqual([]);
    sim.world.destroy(entity);
    advance();
    expect(index.posts.has(entity)).toBe(false);
    expect(mirror.verifyIndexes()).toEqual([]);
  });

  it('clips unknown ground and map edges while keeping explored terrain', () => {
    const fog: FogView = {
      player: 0,
      mode: FOG_MODE.CLASSIC_FOG_OF_WAR,
      generation: 1,
      cellsWide: 20,
      cellsHigh: 20,
      stateAt: (cx) => (cx < 5 ? FOG_STATE.EXPLORED : FOG_STATE.UNEXPLORED),
    };
    expect(exploredOverlayNode(fog, 4, 4)).toBe(true);
    expect(exploredOverlayNode(fog, 14, 4)).toBe(false);
    expect(exploredOverlayNode(fog, -2, 4)).toBe(false);
    expect(exploredOverlayNode(fog, 4, 80)).toBe(false);
  });
});
