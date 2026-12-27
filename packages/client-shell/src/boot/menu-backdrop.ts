import { diag } from '@open-northland/platform/log';
import { lastShownStill, randomStill, rememberStill, BACKDROP_STILLS as STILLS } from './backdrop-stills.js';
import { BRAND_BACKDROP } from './brand-art.js';
import { rotationOrder } from './rotation.js';

/**
 * The menu's settlement backdrop, which the editor's first screen shows too: the bundled stills,
 * one up from the first frame and the rest crossfading in, each passing slowly as under a moving camera.
 * Never throws: a still that fails to load leaves the static brand art standing.
 */

/** How long one still stays before the next crossfades in; menu-backdrop.css sizes the matching pan. */
const DWELL_MS = 14_000;
/** Where a pan starts, in % of the layer off its middle. menu-backdrop.css ends it on the other side, and its
 *  enlargement leaves 5% a side at the start, so no edge comes into view. */
const PAN_X_PERCENT = 4;
const PAN_Y_PERCENT = 3;

/** The start of a still's pan as CSS percentages: one of the four diagonals, drawn from `random`. */
export function panStart(random: () => number): { readonly x: string; readonly y: string } {
  const side = (percent: number): string => `${random() < 0.5 ? -percent : percent}%`;
  return { x: side(PAN_X_PERCENT), y: side(PAN_Y_PERCENT) };
}

/**
 * Puts the backdrop under everything else in `parent` and starts its rotation. `signal` ends the
 * rotation, which otherwise keeps swapping stills after the screen leaves.
 */
export function mountMenuBackdrop(parent: HTMLElement, signal: AbortSignal): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'menu-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  const scene = document.createElement('div');
  scene.className = 'menu-backdrop__scene';
  const shade = document.createElement('div');
  shade.className = 'menu-backdrop__shade';
  backdrop.append(scene, shade);
  parent.prepend(backdrop);
  void startRotation(scene, signal);
}

/** Resolves once the rotation is running or the degrade path has logged. */
async function startRotation(host: HTMLElement, signal: AbortSignal): Promise<void> {
  try {
    const front = makeLayer(host);
    const opening = await openOn(front);
    if (opening === null) host.style.setProperty('--menu-scene-art', `url("${BRAND_BACKDROP}")`);
    if (signal.aborted || (await rotate(host, front, opening, signal))) return;
    diag.warn('content', 'menu backdrops unavailable, static backdrop stands');
  } catch (err) {
    diag.warn('content', `menu backdrops failed, static backdrop stands: ${String(err)}`);
  }
}

/**
 * Puts the still the menu opens on up before its first frame, a different one than the last visit
 * showed: the menu appears on a settlement instead of fading into one. Null when it did not load.
 */
async function openOn(layer: HTMLDivElement): Promise<string | null> {
  const opening = randomStill(STILLS, lastShownStill(), Math.random);
  if (opening === null) return null;
  place(layer, opening);
  layer.classList.add('is-visible');
  if (!(await preload(opening))) {
    layer.classList.remove('is-visible');
    return null;
  }
  rememberStill(opening);
  layer.classList.add('is-panning');
  return opening;
}

/** False leaves the static art standing; an aborted menu reports true, having nothing to fall back to. */
async function rotate(
  host: HTMLElement,
  opened: HTMLDivElement,
  opening: string | null,
  signal: AbortSignal,
): Promise<boolean> {
  if (STILLS.length === 0) return false;
  const order = rotationOrder(STILLS, opening, Math.random);
  /** Where in the order the last still asked for stands. */
  let position = opening === null ? -1 : 0;
  /** The next still that loads, so one failed fetch neither blanks the menu nor holds the last still past
   *  its pan; null when none does. */
  const nextStill = async (): Promise<string | null> => {
    for (let left = order.length; left > 0 && !signal.aborted; left -= 1) {
      position = (position + 1) % order.length;
      const still = order[position];
      if (still !== undefined && (await preload(still))) return still;
    }
    return null;
  };

  let front = opened;
  let back = makeLayer(host);
  if (opening === null) {
    const first = await nextStill();
    if (signal.aborted) return true;
    if (first === null) return false;
    showOn(front, first);
  }
  // A single still holds the frame.
  if (order.length < 2) return true;

  const advance = async (): Promise<void> => {
    // Loaded while the current still passes, so a slow download does not keep it waiting at its end.
    const [still] = await Promise.all([nextStill(), dwell()]);
    if (signal.aborted) return;
    if (still !== null) {
      showOn(back, still);
      front.classList.remove('is-visible');
      [front, back] = [back, front];
    }
    void advance();
  };
  void advance();
  return true;
}

const dwell = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, DWELL_MS));

function makeLayer(host: HTMLElement): HTMLDivElement {
  const layer = document.createElement('div');
  layer.className = 'menu-backdrop__still';
  host.append(layer);
  return layer;
}

/** Shows a loaded still and records it as the one on screen. */
function showOn(layer: HTMLDivElement, url: string): void {
  rememberStill(url);
  // Drop the previous pan while the layer is hidden, reflow, then restart it with the new still.
  layer.classList.remove('is-visible', 'is-panning');
  place(layer, url);
  void layer.offsetWidth;
  layer.classList.add('is-visible', 'is-panning');
}

/** Hangs a still on a layer at the start of a new pan. */
function place(layer: HTMLDivElement, url: string): void {
  const start = panStart(Math.random);
  layer.style.backgroundImage = `url("${url}")`;
  layer.style.setProperty('--pan-x', start.x);
  layer.style.setProperty('--pan-y', start.y);
}

function preload(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });
}
