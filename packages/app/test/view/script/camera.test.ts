import type { Camera } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createScriptCamera } from '../../../src/view/script/camera.js';

const SCREEN = { width: 800, height: 600 };
/** Past the longest glide. */
const GLIDED_MS = 10_000;
const SUBJECT = 7;

const snapshotAt = (tick: number): WorldSnapshot =>
  ({ tick, events: [], entities: [] }) as unknown as WorldSnapshot;

function harness() {
  let camera: Camera = { offsetX: SCREEN.width / 2, offsetY: SCREEN.height / 2, scale: 1 };
  const centres: { x: number; y: number }[] = [];
  const centerOn = (x: number, y: number, zoom = camera.scale ?? 1): void => {
    centres.push({ x, y });
    camera = { scale: zoom, offsetX: SCREEN.width / 2 - x * zoom, offsetY: SCREEN.height / 2 - y * zoom };
  };
  const scriptCamera = createScriptCamera({
    camera: () => camera,
    screen: () => SCREEN,
    centerOn,
    centerWhileZooming: (x, y) => centerOn(x, y),
  });
  return {
    scriptCamera,
    centres,
    camera: () => camera,
    pan: () => {
      camera = { ...camera, offsetX: camera.offsetX + 5 };
    },
    zoom: (scale: number) => {
      camera = { ...camera, scale };
    },
  };
}

describe('createScriptCamera', () => {
  it('eases from the current view to a point, then lets go', () => {
    const { scriptCamera, centres } = harness();
    scriptCamera.glideTo(1000, 0, 0);
    scriptCamera.frame(snapshotAt(0), 1, 0);
    const first = centres.at(-1);
    expect(first?.x).toBe(0);
    scriptCamera.frame(snapshotAt(0), 1, GLIDED_MS);
    expect(centres.at(-1)).toEqual({ x: 1000, y: 0 });
    const count = centres.length;
    scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS + 16);
    expect(centres).toHaveLength(count);
  });

  it('glides to a followed anchor that jumped instead of cutting to it', () => {
    const { scriptCamera, centres } = harness();
    let x = 0;
    const subject = { entity: SUBJECT, anchorOf: () => ({ x, y: 0 }), keepsThroughZoom: false };
    scriptCamera.follow(subject, { x: 0, y: 0 }, 0);
    scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS);
    x = 2000;
    scriptCamera.frame(snapshotAt(2), 1, GLIDED_MS);
    expect(centres.at(-1)?.x).toBe(0);
    scriptCamera.frame(snapshotAt(2), 1, 2 * GLIDED_MS);
    expect(centres.at(-1)?.x).toBe(2000);
  });

  it('keeps a follow through a zoom only when asked to, centred at the new zoom', () => {
    const { scriptCamera, centres, camera, pan, zoom } = harness();
    const at = { x: 300, y: 200 };
    const followThroughZoom = (keepsThroughZoom: boolean): void => {
      zoom(1);
      scriptCamera.follow({ entity: SUBJECT, anchorOf: () => at, keepsThroughZoom }, at, 0);
      scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS);
      zoom(2);
      scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS);
    };
    followThroughZoom(true);
    expect(scriptCamera.followed()).toBe(SUBJECT);
    expect(centres.at(-1)).toEqual(at);
    expect(camera()).toEqual({ scale: 2, offsetX: 400 - 600, offsetY: 300 - 400 });
    pan();
    scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS);
    expect(scriptCamera.followed()).toBeNull();
    followThroughZoom(false);
    expect(scriptCamera.followed()).toBeNull();
  });

  it('gives the view back when the player moves it', () => {
    const { scriptCamera, centres, pan } = harness();
    scriptCamera.glideTo(1000, 0, 0);
    scriptCamera.frame(snapshotAt(0), 1, 100);
    const count = centres.length;
    pan();
    scriptCamera.frame(snapshotAt(0), 1, 200);
    scriptCamera.frame(snapshotAt(0), 1, GLIDED_MS);
    expect(centres).toHaveLength(count);
  });

  it('holds a fixed view against every player move, zoom and script move until it is freed', () => {
    const { scriptCamera, centres, camera, pan, zoom } = harness();
    scriptCamera.fix(1000, 0, 0);
    scriptCamera.frame(snapshotAt(0), 1, GLIDED_MS);
    expect(centres.at(-1)).toEqual({ x: 1000, y: 0 });
    pan();
    zoom(2);
    scriptCamera.glideTo(0, 500, GLIDED_MS);
    scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS + 16);
    expect(centres.at(-1)).toEqual({ x: 1000, y: 0 });
    expect(camera().scale).toBe(1);
    // Fixing the held point again starts no new glide.
    scriptCamera.fix(1000, 0, GLIDED_MS + 32);
    scriptCamera.frame(snapshotAt(1), 1, GLIDED_MS + 32);
    expect(centres.at(-1)).toEqual({ x: 1000, y: 0 });
    scriptCamera.unfix();
    const count = centres.length;
    pan();
    scriptCamera.frame(snapshotAt(2), 1, GLIDED_MS + 48);
    expect(centres).toHaveLength(count);
  });
});
