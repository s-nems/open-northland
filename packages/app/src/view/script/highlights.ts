import type { Camera, ElevationField } from '@open-northland/render';
import { nodeOfPosition, type ScriptHighlight, type WorldSnapshot } from '@open-northland/sim';
import { positionOf, standingEntity } from '@open-northland/world/game/snapshot/index';
import type { HighlightOverlay, ScreenBox } from '../../hud/highlights.js';
import { entityAnchor } from '../projections/entity-anchor.js';
import type { ScriptMarkers } from './markers.js';

/** The box (screen px at zoom 1) a pointed-at human's bubble stands over: the figure and the marker's
 *  arrows above its head, centred on its ground anchor. */
const PERSON_BOX_WIDTH = 40;
const PERSON_BOX_HEIGHT = 64;

export interface ScriptHighlightsDeps {
  /** The seat whose highlights show; null for a viewer of every seat. */
  readonly seat: () => number | null;
  readonly overlay: Pick<HighlightOverlay, 'show' | 'frame'>;
  readonly markers: Pick<ScriptMarkers, 'follow'>;
  /** The map's own string by id, for the bubbles. */
  readonly mapText: (stringId: number) => string | undefined;
  /** Whether the viewer sees the cell of a half-cell node; absent, everything is seen. */
  readonly seesNode?: ((hx: number, hy: number) => boolean) | undefined;
  /** Whether the world shows at a client-px point, not covered by the HUD: a pointed-at human's bubble
   *  shows only there. */
  readonly worldShowsAt: (x: number, y: number) => boolean;
  readonly elevation?: ElevationField | undefined;
}

/** What a map's rules highlight for the viewer: the controls of the interface, and the humans the
 *  markers point at. */
export interface ScriptHighlights {
  /** Every seat's highlights as the sim keeps them, in place of the last list. */
  set(highlights: readonly ScriptHighlight[]): void;
  /** Where a pointed-at human stands, world px, while the viewer sees its ground: a highlight never
   *  shows a human the fog hides. */
  seenAnchor(snapshot: WorldSnapshot, entity: number): { x: number; y: number } | null;
  /** Once a frame, after the HUD's paint. */
  frame(
    snapshot: WorldSnapshot,
    camera: Camera,
    screen: { readonly width: number; readonly height: number },
  ): void;
}

export function createScriptHighlights(deps: ScriptHighlightsDeps): ScriptHighlights {
  let kept: readonly ScriptHighlight[] = [];
  /** The seat the highlights were last shown for. */
  let shownSeat: number | null | undefined;

  const show = (): void => {
    const seat = deps.seat();
    shownSeat = seat;
    // A viewer of no seat sees every seat's, as with the map's notices.
    const seen = kept.filter((each) => seat === null || each.seat === null || each.seat === seat);
    deps.overlay.show(
      seen.map(({ target, text }) => ({
        target,
        text: text === undefined ? null : (deps.mapText(text) ?? null),
      })),
    );
    // One group highlighted for the seat and for every seat is one set of arrows.
    deps.markers.follow([
      ...new Set(seen.flatMap(({ target }) => (target.kind === 'people' ? target.entities : []))),
    ]);
  };

  const seenAnchor = (snapshot: WorldSnapshot, entity: number): { x: number; y: number } | null => {
    const standing = standingEntity(snapshot, entity);
    const position = standing === undefined ? undefined : positionOf(standing, snapshot.tick);
    if (position === undefined) return null;
    const node = nodeOfPosition(position.x, position.y);
    if (deps.seesNode?.(node.hx, node.hy) === false) return null;
    return entityAnchor(snapshot, entity, deps.elevation);
  };

  /** The first human of a people highlight seen on screen and not under the HUD, boxed for its bubble. */
  const peopleBox = (
    snapshot: WorldSnapshot,
    camera: Camera,
    screen: { readonly width: number; readonly height: number },
    entities: readonly number[],
  ): ScreenBox | null => {
    const zoom = camera.scale ?? 1;
    for (const entity of entities) {
      const anchor = seenAnchor(snapshot, entity);
      if (anchor === null) continue;
      const x = anchor.x * zoom + camera.offsetX;
      const y = anchor.y * zoom + camera.offsetY;
      if (x < 0 || y < 0 || x > screen.width || y > screen.height) continue;
      if (!deps.worldShowsAt(x, y)) continue;
      const width = PERSON_BOX_WIDTH * zoom;
      return { left: x - width / 2, top: y - PERSON_BOX_HEIGHT * zoom, width, bottom: y };
    }
    return null;
  };

  return {
    set(highlights) {
      kept = highlights;
      show();
    },
    seenAnchor,
    frame(snapshot, camera, screen) {
      if (deps.seat() !== shownSeat) show();
      deps.overlay.frame((target) => peopleBox(snapshot, camera, screen, target.entities));
    },
  };
}
