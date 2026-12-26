import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { node } from '../../../dom.js';
import { paintMapThumb } from '../../../map-select/card.js';

/** The maps of the pool as the room knows them. */
export interface PoolMaps {
  /** Null for a map this game does not have. */
  readonly item: (mapId: string) => MapSelectItem | null;
  readonly title: (mapId: string) => string;
}

/** What the tiles show: the pool as it is, the one map played (`pick` lets the player take another), the maps
 *  the player strikes out, or the draw passing over them all. */
export type Tiles =
  | { readonly kind: 'pool' }
  | { readonly kind: 'one'; readonly mapId: string; readonly pick: boolean }
  | {
      readonly kind: 'strike';
      readonly struck: readonly string[];
      /** No further map may be struck. */
      readonly full: boolean;
      readonly connected: boolean;
    }
  | { readonly kind: 'draw' };

/** The most maps beside each other; a larger pool takes a second row. */
const ROW = 6;
/** Up to so many keep to one row on every screen. */
const FEW = 3;
/** How long the light of the draw takes over the whole pool, again and again. A design value. */
const DRAW_PASS_MS = 1700;

/** The pool of maps, on the same tiles from the room's opening to the start. */
export function mapTiles(maps: PoolMaps, onClick: (mapId: string) => void) {
  const root = node('div', 'network-pool');
  const grid = node('div', 'network-pool__grid');
  grid.setAttribute('role', 'group');
  root.append(grid);
  let laid = '';
  let tiles: ReadonlyMap<string, HTMLButtonElement> = new Map();

  /** Anew only for other maps, or for their names and pictures once those are known. */
  function lay(pool: readonly string[]): void {
    const key = JSON.stringify(pool.map((mapId) => [mapId, maps.title(mapId), maps.item(mapId) !== null]));
    if (key === laid) return;
    laid = key;
    const columns = pool.length > ROW ? Math.ceil(pool.length / 2) : pool.length;
    grid.classList.toggle('is-long', pool.length > ROW);
    grid.classList.toggle('is-few', pool.length <= FEW);
    grid.style.setProperty('--columns', String(columns));
    grid.style.setProperty('--pass-cycle', `${DRAW_PASS_MS}ms`);
    const held = [...tiles].find(([, tile]) => tile === document.activeElement)?.[0];
    tiles = new Map(
      pool.map((mapId, place) => {
        const tile = node('button', 'network-pool__tile');
        tile.type = 'button';
        tile.style.setProperty('--pass-delay', `${(DRAW_PASS_MS / pool.length) * place}ms`);
        const picture = node('span', 'main-menu__map-thumb network-pool__picture');
        const item = maps.item(mapId);
        if (item !== null) paintMapThumb(picture, item);
        tile.append(picture, node('strong', 'network-pool__name', maps.title(mapId)));
        tile.addEventListener('click', () => onClick(mapId));
        return [mapId, tile];
      }),
    );
    grid.replaceChildren(...tiles.values());
    if (held !== undefined) tiles.get(held)?.focus();
  }
  return {
    root,
    /** `label` is what the maps are shown for. */
    update(pool: readonly string[], view: Tiles, label: string): void {
      grid.setAttribute('aria-label', label);
      // A match may still be on a map that has left the pool.
      lay('mapId' in view && !pool.includes(view.mapId) ? [...pool, view.mapId] : pool);
      for (const [mapId, tile] of tiles) {
        const marked =
          view.kind === 'strike' ? view.struck.includes(mapId) : view.kind === 'one' && view.mapId === mapId;
        const { classList } = tile;
        classList.toggle('is-played', view.kind === 'one' && marked);
        classList.toggle('is-out', view.kind === 'one' && !marked);
        classList.toggle('is-struck', view.kind === 'strike' && marked);
        classList.toggle('is-kept', view.kind === 'strike' && !marked);
        classList.toggle('is-passed', view.kind === 'draw');
        if (view.kind === 'pool' || view.kind === 'draw') tile.removeAttribute('aria-pressed');
        else tile.setAttribute('aria-pressed', String(marked));
        tile.disabled =
          view.kind === 'strike'
            ? !view.connected || (view.full && !marked)
            : !(view.kind === 'one' && view.pick);
      }
    },
  };
}
