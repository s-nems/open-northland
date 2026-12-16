import { element, setStyleVar } from '@open-northland/ui/parts/dom';
import type { CameraController } from '@open-northland/world-view/camera/index';

/** How long the ring at a shown place pulses and fades, in ms. An editor design value. */
const PULSE_MS = 1600;
const PERCENT = 100;

/** A point of the drawn map in world px, before the camera. */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * A ring over the map that shows where the view was moved to: it pulses, fades and leaves. It follows the
 * view while it shows and costs nothing afterwards.
 */
export interface PlaceMarker {
  /** The layer the ring draws on, which covers the map view. */
  readonly element: HTMLElement;
  show(at: MapPoint): void;
  dispose(): void;
}

export function createPlaceMarker(camera: Pick<CameraController, 'uncoveredView'>): PlaceMarker {
  const layer = element('div', 'editor-place-marks');
  layer.setAttribute('aria-hidden', 'true');
  setStyleVar(layer, '--editor-place-mark-ms', `${PULSE_MS}ms`);
  let ring: HTMLElement | null = null;
  let frame = 0;

  const remove = (): void => {
    cancelAnimationFrame(frame);
    ring?.remove();
    ring = null;
  };
  /** Stand on `at` as the view shows the map now, in shares of the view so no scale enters. */
  const place = (node: HTMLElement, at: MapPoint): void => {
    const view = camera.uncoveredView();
    node.style.left = `${((at.x - view.minX) / (view.maxX - view.minX)) * PERCENT}%`;
    node.style.top = `${((at.y - view.minY) / (view.maxY - view.minY)) * PERCENT}%`;
  };

  return {
    element: layer,
    show(at) {
      remove();
      // A new ring starts its pulse from the beginning.
      const shown = element('div', 'editor-place-mark');
      ring = shown;
      place(shown, at);
      layer.append(shown);
      const ends = performance.now() + PULSE_MS;
      const follow = (time: number): void => {
        if (time >= ends) {
          remove();
          return;
        }
        place(shown, at);
        frame = requestAnimationFrame(follow);
      };
      frame = requestAnimationFrame(follow);
    },
    dispose() {
      remove();
      layer.remove();
    },
  };
}
