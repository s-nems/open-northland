import type { ScriptLandscapeSprites } from '@open-northland/content/map/script-landscape-sprites';
import { type FlamePoint, flamePoint, type GroundWave, type MapObjectSprite } from '@open-northland/render';
import type { LandscapeEditView, SimEvent } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';

interface LandscapeSurface {
  addMapObjects(sprites: readonly MapObjectSprite[]): void;
  removeMapObject(sprite: MapObjectSprite): void;
  removeGroundWave(wave: GroundWave): void;
  awaitFlames(points: readonly FlamePoint[]): void;
}

/** The script's landscape edits kept on the surface: synced on its events, and never after `dispose`. */
export interface ScriptLandscapes {
  readonly onEvents: (events: readonly SimEvent[]) => void;
  readonly dispose: () => void;
}

export function bindScriptLandscapes(
  host: Pick<SessionHost, 'landscapeEdits'>,
  surface: LandscapeSurface,
  initial: ReadonlyMap<number, MapObjectSprite>,
  { spriteFor, flames }: ScriptLandscapeSprites,
  initialWaves: ReadonlyMap<number, GroundWave>,
): ScriptLandscapes {
  // A fire the map stood in a torch may be put out by the script, which leaves the torch dark too.
  const placed = [...initial.values()].filter((sprite) => sprite.burns === true).map(flamePoint);
  surface.awaitFlames([...flames, ...placed]);
  const removed = new Set<number>();
  const added = new Map<number, MapObjectSprite>();
  const apply = (edits: LandscapeEditView): void => {
    for (const id of edits.removed) {
      if (removed.has(id)) continue;
      removed.add(id);
      const sprite = initial.get(id);
      if (sprite !== undefined) surface.removeMapObject(sprite);
      const wave = initialWaves.get(id);
      if (wave !== undefined) surface.removeGroundWave(wave);
    }
    const live = new Set(edits.added.map((placement) => placement.id));
    for (const [id, sprite] of added) {
      if (live.has(id)) continue;
      surface.removeMapObject(sprite);
      added.delete(id);
    }
    const fresh: MapObjectSprite[] = [];
    for (const placement of edits.added) {
      if (added.has(placement.id) || placement.resourceBacked === true) continue;
      const sprite = spriteFor(placement);
      if (sprite === undefined) continue;
      added.set(placement.id, sprite);
      fresh.push(sprite);
    }
    if (fresh.length > 0) surface.addMapObjects(fresh);
  };
  // Each answer is the whole edit state, so only the latest asked is applied, and none once disposed.
  let asked = 0;
  let disposed = false;
  const sync = (): void => {
    const request = ++asked;
    void host.landscapeEdits().then((edits) => {
      if (request === asked && !disposed) apply(edits);
    });
  };
  sync();
  return {
    onEvents: (events) => {
      if (events.some((event) => event.kind === 'missionLandscapeChanged')) sync();
    },
    dispose: () => {
      disposed = true;
    },
  };
}
