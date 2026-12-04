import { button, setAttribute, setTip } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { lineGlyph } from '../../../shell/glyphs.js';
import type { FloatingBox, FloatingWindow } from './floating-window.js';
import { headToggle } from './head.js';

/* A folded map. */
const MAP_GLYPH = lineGlyph('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>');
/* Four corners pointing out, and pointing in. */
const MAXIMISE_GLYPH = lineGlyph('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>');
const RESTORE_GLYPH = lineGlyph('<path d="M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5"/>');

/** The share of the maximised box a window takes when it leaves maximised before the author ever
 *  placed it, centred: an editor design value. */
const RESTORED_SHARE = 0.75;

/** Where the window stands, kept for the session. `at`: its box, or maximised between the frame's
 *  bars, following the frame; `free`: the box the author last left it at, which leaving maximised
 *  brings back; `undock`: while „pokaż mapę” docks it, where leaving the dock goes back to. */
export interface WindowPlaces {
  at: FloatingBox | 'maximised';
  free: FloatingBox | null;
  undock: FloatingBox | 'maximised' | null;
}

export const firstPlaces = (): WindowPlaces => ({ at: 'maximised', free: null, undock: null });

/** `places` after the maximise button: maximised goes back to the free box, else to maximised, out of
 *  the dock. `maximised` is the box it fills, read only for a window never placed. */
export function pressMaximise(places: WindowPlaces, maximised: () => FloatingBox): WindowPlaces {
  if (places.at !== 'maximised') {
    const free = places.undock === null ? places.at : places.free;
    return { at: 'maximised', free, undock: null };
  }
  const back = places.free ?? shrunk(maximised(), RESTORED_SHARE);
  return { at: back, free: back, undock: null };
}

/** `places` after „pokaż mapę”: docked at `docked`, or out of the dock back where it stood. */
export function pressDock(places: WindowPlaces, docked: () => FloatingBox): WindowPlaces {
  if (places.undock !== null) return { ...places, at: places.undock, undock: null };
  return { ...places, at: docked(), undock: places.at };
}

/** `places` once the author dragged or sized the window to `box`: free there. */
export const movedTo = (box: FloatingBox): WindowPlaces => ({ at: box, free: box, undock: null });

const shrunk = (box: FloatingBox, share: number): FloatingBox => ({
  left: box.left + (box.width * (1 - share)) / 2,
  top: box.top + (box.height * (1 - share)) / 2,
  width: box.width * share,
  height: box.height * share,
});

/** The box of `part`, a part of `frame`, in `frame`'s design px. */
function boxIn(frame: HTMLElement, part: HTMLElement): FloatingBox {
  const outer = frame.getBoundingClientRect();
  const inner = part.getBoundingClientRect();
  const scale = outer.width / frame.offsetWidth || 1;
  return {
    left: (inner.left - outer.left) / scale,
    top: (inner.top - outer.top) / scale,
    width: inner.width / scale,
    height: inner.height / scale,
  };
}

export interface PlaceToggleDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly frame: () => HTMLElement;
  /** The part of the frame where the map shows, between the frame's bars right of the stage's panel. */
  readonly mapView: () => HTMLElement;
  readonly places: WindowPlaces;
  readonly window: () => Pick<FloatingWindow, 'moveTo'>;
  /** The window moved in or out of its dock or maximised. */
  readonly moved: () => void;
}

/** The head's maximise button and „pokaż mapę”, each turning the other off. */
export interface PlaceToggles {
  readonly maximise: HTMLButtonElement;
  readonly dock: HTMLButtonElement;
  /** The author placed the window at `box`. */
  placed(box: FloatingBox): void;
}

/** The whole width of `frame` between its bars, measured on each call: the map's rows. */
export function maximisedBox(frame: HTMLElement, mapView: HTMLElement): FloatingBox {
  const rows = boxIn(frame, mapView);
  return { left: 0, top: rows.top, width: frame.offsetWidth, height: rows.height };
}

export function createPlaceToggles(deps: PlaceToggleDeps): PlaceToggles {
  const { places, words } = deps;
  const maximise = button('editor-flow__toggle editor-flow__toggle--glyph');
  setAttribute(maximise, 'aria-label', words.maximise);
  setTip(maximise, words.maximiseTip);
  const dock = headToggle(MAP_GLYPH, words.showMap, words.showMapTip);
  const pressed = (): void => {
    const full = places.at === 'maximised';
    setAttribute(maximise, 'aria-pressed', String(full));
    maximise.innerHTML = full ? RESTORE_GLYPH : MAXIMISE_GLYPH;
    setAttribute(dock, 'aria-pressed', String(places.undock !== null));
  };
  const show = (next: WindowPlaces): void => {
    Object.assign(places, next);
    deps.window().moveTo(places.at === 'maximised' ? null : places.at);
    pressed();
    deps.moved();
  };
  maximise.addEventListener('click', () =>
    show(pressMaximise(places, () => maximisedBox(deps.frame(), deps.mapView()))),
  );
  // Over the stage's panel left of the map, between the frame's bars, measured on each press: each
  // stage's panel has its own width.
  dock.addEventListener('click', () =>
    show(
      pressDock(places, () => {
        const rows = boxIn(deps.frame(), deps.mapView());
        return { left: 0, top: rows.top, width: rows.left, height: rows.height };
      }),
    ),
  );
  pressed();
  return {
    maximise,
    dock,
    placed(box) {
      Object.assign(places, movedTo(box));
      pressed();
    },
  };
}
