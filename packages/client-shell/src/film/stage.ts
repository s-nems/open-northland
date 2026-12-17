import { inertOthers } from '@open-northland/ui/confirm';
import { createFloatingWindow, type FloatingBox, type FrameSize } from '@open-northland/ui/floating-window';
import { EVERY_FIELD_KEY, FIELD_KEYS_ATTRIBUTE } from '@open-northland/ui/hotkeys';
import { createHudPlane } from '@open-northland/ui/root';

/** Full size fills the game window (never the screen); a window can be dragged, sized and closed. */
export type FilmSize = 'full' | 'window';

/** Where the film stands: the game's HUD plane, or a page without one, such as the main menu, which
 *  gets a plane of its own at the HUD `scale` for the film's life. */
export type FilmHost =
  | { readonly kind: 'hud'; readonly plane: HTMLElement }
  | { readonly kind: 'page'; readonly scale: number };

/** Where a window first stands in a frame of `frame`'s size, design px: centred in the box this
 *  answers, as wide as the box lets it be. */
export type FilmRoom = (frame: FrameSize) => FloatingBox;

/** Design values, in design px: a window's least size, and its first width as a share of the frame
 *  between two bounds. */
const LEAST: FrameSize = { width: 320, height: 240 };
const FIRST_WIDTH_SHARE = 0.4;
const FIRST_WIDTH_MIN = 360;
const FIRST_WIDTH_MAX = 640;
const FULL_CLASS = 'on-film--full';

export interface FilmStageSpec {
  readonly host: FilmHost;
  readonly title: string;
  readonly size: FilmSize;
  /** Where a window first stands; the whole frame without one. */
  readonly room?: FilmRoom;
  /** The picture's width over its height until the file tells its own. */
  readonly aspect: number;
  /** The picture's stage, which takes the room the window leaves, and the parts below it. */
  readonly stage: HTMLElement;
  readonly below: readonly HTMLElement[];
  /** The close medallion or Esc closed the window. */
  readonly closed: () => void;
  /** Esc in the film, which the film may answer itself: true when it took the press. */
  readonly escape: (event: KeyboardEvent) => boolean;
}

/** The film's place on the page in either size. Its elements never move between the sizes, so a
 *  switch leaves playback, sound and subtitles running. */
export interface FilmStage {
  readonly root: HTMLElement;
  size(): FilmSize;
  setSize(size: FilmSize): void;
  setAspect(aspect: number): void;
  /** Places a window the viewer has not moved again, after a part below the picture came or went. */
  refit(): void;
  dispose(): void;
}

/** The plane the film stands on, and for a page the layer that holds the plane over the whole page and
 *  leaves the page working around the window. */
function hostPlane(host: FilmHost): { readonly plane: HTMLElement; readonly layer: HTMLElement | null } {
  if (host.kind === 'hud') return { plane: host.plane, layer: null };
  const layer = document.createElement('div');
  layer.className = 'on-film-layer';
  const plane = createHudPlane(host.scale).element;
  layer.append(plane);
  document.body.append(layer);
  return { plane, layer };
}

export function createFilmStage(spec: FilmStageSpec): FilmStage {
  const { plane, layer } = hostPlane(spec.host);
  let size = spec.size;
  let aspect = spec.aspect;
  /** Where the viewer last left the window; null while it stands where it first opened. */
  let placed: FloatingBox | null = null;
  let releaseInert: (() => void) | null = null;
  /** The window, which the floating window asks for a first box before it exists. */
  let measured: HTMLElement | null = null;
  const frameSize = (): FrameSize => ({ width: plane.offsetWidth, height: plane.offsetHeight });
  const firstBox = (): FloatingBox => {
    const frame = frameSize();
    const room = spec.room?.(frame) ?? { left: 0, top: 0, ...frame };
    const share = Math.round(frame.width * FIRST_WIDTH_SHARE);
    // The rails, the mat, the head and the parts below the picture stand around the stage.
    const sides = measured === null ? 0 : measured.offsetWidth - spec.stage.offsetWidth;
    const chrome = measured === null ? 0 : measured.offsetHeight - spec.stage.offsetHeight;
    const roomWidth = Math.min(room.width, Math.floor((room.height - chrome) * aspect) + sides);
    const width = Math.max(
      LEAST.width,
      Math.min(FIRST_WIDTH_MAX, Math.max(FIRST_WIDTH_MIN, share), roomWidth),
    );
    const height = Math.round((width - sides) / aspect) + chrome;
    return {
      left: room.left + Math.round((room.width - width) / 2),
      top: room.top + Math.round((room.height - height) / 2),
      width,
      height,
    };
  };
  const floating = createFloatingWindow({
    title: spec.title,
    frame: plane,
    box: null,
    place: () => (size === 'full' ? { left: 0, top: 0, ...frameSize() } : (placed ?? firstBox())),
    least: LEAST,
    className: 'on-film',
    moved: (box) => {
      placed = box;
    },
    closed: spec.closed,
    escape: spec.escape,
  });
  const root = floating.element;
  measured = root;
  floating.body.append(spec.stage, ...spec.below);
  // A click on the picture focuses the film, not the page, so its keys stay out of the menu and game.
  root.tabIndex = -1;
  // Keys pressed with focus in the film are the film's, whatever the game binds them to.
  root.setAttribute(FIELD_KEYS_ATTRIBUTE, EVERY_FIELD_KEY);
  root.style.setProperty('--film-aspect', String(aspect));
  const apply = (): void => {
    const full = size === 'full';
    root.classList.toggle(FULL_CLASS, full);
    if (full) root.setAttribute('aria-modal', 'true');
    else root.removeAttribute('aria-modal');
    if (full && releaseInert === null) {
      releaseInert = layer === null ? inertOthers(plane, root) : inertOthers(document.body, layer);
    } else if (!full && releaseInert !== null) {
      releaseInert();
      releaseInert = null;
    }
    floating.moveTo(null);
  };
  const refit = (): void => {
    if (size === 'window' && placed === null) floating.moveTo(null);
  };
  floating.open();
  apply();
  return {
    root,
    size: () => size,
    setSize(next) {
      if (next === size) return;
      size = next;
      apply();
    },
    setAspect(next) {
      if (!(next > 0) || next === aspect) return;
      aspect = next;
      root.style.setProperty('--film-aspect', String(aspect));
      refit();
    },
    refit,
    dispose() {
      releaseInert?.();
      releaseInert = null;
      floating.dispose();
      layer?.remove();
    },
  };
}
