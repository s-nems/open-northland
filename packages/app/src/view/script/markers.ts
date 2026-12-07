import {
  type Camera,
  type ElevationField,
  halfCellToScreen,
  PalettedSprite,
  type PaletteLut,
} from '@open-northland/render';
import type { HalfCellNode, SimEvent, WorldSnapshot } from '@open-northland/sim';
import { Container, Graphics } from 'pixi.js';
import type { GuiArt } from '../../content/gui/art.js';
import { entityAnchor } from '../projections/entity-anchor.js';

/**
 * The map script's ten GUI marker slots, drawn as a screen overlay over the world at each point's
 * projected position, the way the original draws them (reading: it cycles six bobs of the GUI sheet
 * at 150 ms through the local player's `human_playerNN` palette, whether the ground is explored or not).
 * The humans a people highlight points at carry the same marker wherever they walk, which is ours.
 */

/** The six GUI sheet bobs the marker cycles through, and the cycle's pace (reading). */
const GUI_MARKER_FRAMES = [0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf] as const;
const GUI_MARKER_FRAME_MS = 150;
/** How far (screen px at zoom 1) past the screen edge a marker is still placed, so a bob's own
 *  offsets never pop it in. */
const OFFSCREEN_MARGIN = 64;
/** Half-side (screen px at zoom 1) and colour of the flat fallback diamond without decoded art. */
const FALLBACK_HALF = 8;
const FALLBACK_COLOR = 0xffd24a;

/** The GUI sheet the marker bobs are cut from and the player palettes they draw through. */
export interface ScriptMarkerArt {
  readonly gui: GuiArt;
  /** Every colour slot's player palette, row = colour slot. */
  readonly players: PaletteLut;
}

export interface ScriptMarkers {
  /** Apply a GUI marker event; every other event is ignored. */
  apply(event: SimEvent): void;
  /** The humans a people highlight points at, replacing the last list. */
  follow(entities: readonly number[]): void;
  /** Per-frame: re-place every marker under the camera, a followed human's at its anchor in `snapshot`. */
  update(
    camera: Camera,
    screen: { readonly width: number; readonly height: number },
    nowMs: number,
    snapshot: WorldSnapshot,
  ): void;
  dispose(): void;
}

/** `colourSlot` answers the colour slot of the seat the view shows, read every frame. */
export function createScriptMarkers(
  parent: Container,
  art: ScriptMarkerArt | null,
  colourSlot: () => number,
  elevation?: ElevationField,
): ScriptMarkers {
  const container = new Container();
  parent.addChild(container);
  const fallback = new Graphics();
  container.addChild(fallback);
  /** Marked points by slot. */
  const gui = new Map<number, HalfCellNode>();
  let followed: readonly number[] = [];
  /** The world-px points marked this frame, reused across frames. */
  const points: { x: number; y: number }[] = [];
  const sprites: PalettedSprite[] = [];
  /** Whether the flat fallback holds strokes, so an empty frame never dirties it. */
  let drawnFallback = false;

  const spriteAt = (i: number, gfx: number, row: number): PalettedSprite | null => {
    if (art === null) return null;
    const { layer } = art.gui;
    const frame = layer.atlas.frames.get(gfx);
    if (frame === undefined) return null;
    let sprite = sprites[i];
    if (sprite === undefined) {
      // No colour key: the black player's ramp lies in the band the GUI keys as near-black backdrop.
      sprite = new PalettedSprite(art.players.source, art.players.colours);
      sprites.push(sprite);
      container.addChild(sprite);
    }
    // Only a new bob re-frames: `stretchToRect` voids `setFrame`'s own unchanged-frame check.
    if (sprite.frame !== frame) sprite.setFrame(layer.source, frame, layer.atlas.width, layer.atlas.height);
    if (sprite.player !== row) sprite.player = row;
    sprite.visible = true;
    return sprite;
  };

  return {
    apply(event) {
      if (event.kind !== 'missionGuiMarker') return;
      if (event.placed) gui.set(event.marker, event.point);
      else gui.delete(event.marker);
    },
    follow(entities) {
      followed = entities;
    },
    update(camera, screen, nowMs, snapshot) {
      if (
        gui.size === 0 &&
        followed.length === 0 &&
        !drawnFallback &&
        sprites.every((sprite) => !sprite.visible)
      )
        return;
      const zoom = camera.scale ?? 1;
      const phase = Math.floor(nowMs / GUI_MARKER_FRAME_MS) % GUI_MARKER_FRAMES.length;
      const gfx = GUI_MARKER_FRAMES[phase] ?? GUI_MARKER_FRAMES[0];
      if (drawnFallback) fallback.clear();
      drawnFallback = false;
      for (const sprite of sprites) sprite.visible = false;
      const row = colourSlot();
      const margin = OFFSCREEN_MARGIN * zoom;
      points.length = 0;
      for (const { hx, hy } of gui.values()) {
        const world = halfCellToScreen(hx, hy);
        points.push({ x: world.x, y: world.y - (elevation?.liftAtNode(hx, hy) ?? 0) });
      }
      for (const entity of followed) {
        const anchor = entityAnchor(snapshot, entity, elevation);
        if (anchor !== null) points.push(anchor);
      }
      let placed = 0;
      for (const point of points) {
        const sx = point.x * zoom + camera.offsetX;
        const sy = point.y * zoom + camera.offsetY;
        // A marker off the screen costs nothing: no sprite is placed or uploaded for it.
        if (sx < -margin || sy < -margin || sx > screen.width + margin || sy > screen.height + margin)
          continue;
        const sprite = spriteAt(placed, gfx, row);
        const frame = art?.gui.layer.atlas.frames.get(gfx);
        if (sprite !== null && frame !== undefined) {
          placed++;
          sprite.stretchToRect(
            sx + frame.offsetX * zoom,
            sy + frame.offsetY * zoom,
            frame.width * zoom,
            frame.height * zoom,
            screen.width,
            screen.height,
          );
          continue;
        }
        const half = FALLBACK_HALF * zoom;
        fallback
          .moveTo(sx, sy - half)
          .lineTo(sx + half, sy)
          .lineTo(sx, sy + half)
          .lineTo(sx - half, sy)
          .closePath()
          .fill(FALLBACK_COLOR);
        drawnFallback = true;
      }
    },
    dispose() {
      container.destroy({ children: true });
    },
  };
}
