import type { LoadedMapObjects, MapObjectsData } from '@open-northland/content/object-gfx/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { HalfCellNode } from '@open-northland/sim';
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createGroundMarkers } from '../../../src/view/script/ground-markers.js';

const AREA_FLAG = 'player01 work extern 01';
const MAGIC_LAYERS = ['fx fire incense', 'fx fire small', 'fx star', 'fx fog waterfall'];
const FIRE = 'fx fire';
const IMPORT_MARKER = 'fx Marker';
const IMPORT_RAISE = 60;
const HILL_LIFT = 5;
const A: HalfCellNode = { hx: 4, hy: 6 };
const B: HalfCellNode = { hx: 8, hy: 6 };

/** Let every pending load resolve and its continuation run. */
const landed = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Drawn {
  readonly type: string;
  readonly hx: number;
  readonly lift: number | undefined;
  readonly decor: boolean;
}

function harness() {
  /** What each loaded sprite was loaded for. */
  const loadedFor = new Map<MapObjectSprite, { readonly type: string; readonly hx: number }>();
  const drawn = new Set<MapObjectSprite>();
  const pending: (() => void)[] = [];
  let loads = 0;
  const load = (objects: MapObjectsData): Promise<LoadedMapObjects> => {
    loads++;
    return new Promise((resolve) => {
      pending.push(() => {
        const byPlacement = new Map<number, MapObjectSprite>();
        for (let i = 0; i * 3 < objects.placements.length; i++) {
          const [hx = 0, , type = 0] = objects.placements.slice(i * 3, i * 3 + 3);
          // As the loader returns a record that stands on no ground: flat decor, lifted by the hill.
          const sprite: MapObjectSprite = {
            x: 0,
            y: 0,
            source: Texture.EMPTY.source,
            frames: [],
            scale: 1,
            decor: true,
            phase: 0,
            lift: HILL_LIFT,
          };
          loadedFor.set(sprite, { type: objects.types[type] ?? '', hx });
          byPlacement.set(i, sprite);
        }
        resolve({ sprites: [...byPlacement.values()], byPlacement });
      });
    });
  };
  const markers = createGroundMarkers(
    {
      addMapObjects: (sprites) => {
        for (const sprite of sprites) drawn.add(sprite);
      },
      removeMapObject: (sprite) => drawn.delete(sprite),
    },
    load,
  );
  const landAll = async (): Promise<void> => {
    for (const land of pending.splice(0)) land();
    await landed();
  };
  // A drawn copy keeps the loaded sprite's frames array, which identifies its record.
  const origin = (sprite: MapObjectSprite) =>
    [...loadedFor].find(([loaded]) => loaded.frames === sprite.frames)?.[1] ?? { type: '', hx: -1 };
  const view = (): Drawn[] =>
    [...drawn].map((sprite) => ({ ...origin(sprite), lift: sprite.lift, decor: sprite.decor }));
  return { markers, view, landAll, loads: () => loads };
}

describe('createGroundMarkers', () => {
  it('stands a work flag among the standing objects on each ring point and takes it away again', async () => {
    const { markers, view, landAll } = harness();
    markers.apply({ kind: 'missionAreaMarkers', points: [A, B], style: 'area', placed: true });
    await landAll();
    expect(view()).toEqual([
      { type: AREA_FLAG, hx: A.hx, lift: HILL_LIFT, decor: false },
      { type: AREA_FLAG, hx: B.hx, lift: HILL_LIFT, decor: false },
    ]);
    markers.apply({ kind: 'missionAreaMarkers', points: [A], style: 'area', placed: false });
    expect(view().map((s) => s.hx)).toEqual([B.hx]);
  });

  it('stacks the magic effects on one point, lights a fire on another and hangs the import marker above its point', async () => {
    const { markers, view, landAll } = harness();
    const fire: HalfCellNode = { hx: 12, hy: 6 };
    markers.apply({ kind: 'missionAreaMarkers', points: [A], style: 'magic', placed: true });
    markers.apply({ kind: 'missionAreaMarkers', points: [fire], style: 'fire', placed: true });
    markers.apply({ kind: 'missionImportMarker', point: B, placed: true });
    await landAll();
    const types = (hx: number): string[] =>
      view()
        .filter((s) => s.hx === hx)
        .map((s) => s.type);
    expect(types(A.hx)).toEqual(MAGIC_LAYERS);
    expect(types(fire.hx)).toEqual([FIRE]);
    expect(view().filter((s) => s.hx === B.hx)).toEqual([
      { type: IMPORT_MARKER, hx: B.hx, lift: HILL_LIFT + IMPORT_RAISE, decor: false },
    ]);
  });

  it('keeps one marker per point and never draws one taken away while its art loaded', async () => {
    const { markers, view, landAll } = harness();
    markers.apply({ kind: 'missionAreaMarkers', points: [A], style: 'area', placed: true });
    await landAll();
    markers.apply({ kind: 'missionAreaMarkers', points: [A], style: 'magic', placed: true });
    markers.apply({ kind: 'missionImportMarker', point: B, placed: true });
    markers.apply({ kind: 'missionImportMarker', point: B, placed: false });
    await landAll();
    expect(view().map((s) => s.type)).toEqual(MAGIC_LAYERS);
  });

  it('restores a save with one load per style and places nothing once disposed', async () => {
    const { markers, view, landAll, loads } = harness();
    markers.restore([
      { style: 'magic', point: A },
      { style: 'magic', point: B },
      { style: 'import', point: { hx: 12, hy: 6 } },
    ]);
    expect(loads()).toBe(2);
    markers.dispose();
    await landAll();
    expect(view()).toEqual([]);
  });
});
