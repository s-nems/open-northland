import { messages } from '@open-northland/i18n';
import { node } from '../../../dom.js';
import { button } from '../../room/controls.js';
import { fillMapTile, type PoolMaps } from './map-tiles.js';

/** How long the draw is shown, and how much of it passes over the pool before the drawn map stands out.
 *  Design values: long enough to see that a draw happened, short enough to wait for. */
export const DRAW_MS = 2600;
const PASS_MS = 1700;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * The map of the match. A drawn one is first shown being drawn: a light passes over every map of the pool
 * alike, struck out or not, since neither player may learn that a map was.
 */
export function mapReveal(maps: PoolMaps, onDone: () => void) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-draw');
  const title = node('h3');
  title.tabIndex = -1;
  title.setAttribute('role', 'status');
  const pool = node('div', 'network-pool');
  pool.setAttribute('aria-hidden', 'true');
  const drawn = node('div', 'network-draw__map');
  const skip = button(copy.draw.skip, () => finish());
  root.append(title, pool, drawn, skip);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function settle(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    title.textContent = copy.draw.drawn;
    pool.hidden = true;
    skip.hidden = true;
    drawn.hidden = false;
  }
  function finish(): void {
    if (timer === null) return;
    settle();
    onDone();
  }
  return {
    root,
    focus: () => title.focus(),
    /** Whether the draw is still being shown. */
    get running(): boolean {
      return timer !== null;
    },
    /** Shows the drawn map at once. */
    show(mapId: string): void {
      fillMapTile(drawn, mapId, maps);
      settle();
    },
    draw(mapId: string, from: readonly string[]): void {
      fillMapTile(drawn, mapId, maps);
      if (window.matchMedia?.(REDUCED_MOTION).matches === true) {
        settle();
        return;
      }
      title.textContent = copy.draw.drawing;
      pool.replaceChildren(
        ...from.map((each, place) => {
          const tile = node('div', 'network-pool__tile is-passed');
          tile.style.setProperty('--pass-delay', `${(PASS_MS / from.length) * place}ms`);
          tile.style.setProperty('--settle-delay', `${PASS_MS}ms`);
          tile.classList.toggle('is-drawn', each === mapId);
          fillMapTile(tile, each, maps);
          return tile;
        }),
      );
      pool.hidden = false;
      drawn.hidden = true;
      skip.hidden = false;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(finish, DRAW_MS);
    },
    dispose(): void {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
