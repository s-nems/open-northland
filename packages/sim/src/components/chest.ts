import type { ChestKind } from '@open-northland/data';
import { defineComponent, type Entity } from '../ecs/world.js';

/**
 * A closed treasure chest standing on the map. `contents` is the number of the chest type the map
 * authored on it (`CHEST_TYPES`), the key into the sim's chest-contents table. A chest carries a
 * `ResourceFootprint` like a resource node, so it blocks and is worked from its record's cells, and it
 * changes to an {@link OpenedChest} when opened.
 */
export const Chest = defineComponent<{
  kind: ChestKind;
  contents: number;
  /** The `[GfxLandscape]` record the chest stands on: the footprint's source and the render variant.
   *  Absent only on content shipping no chest record. */
  gfxIndex?: number;
}>('Chest', 'economy');

/**
 * The inert visual left by an opened chest. The original's transition moves the placement to the void
 * logic type while selecting the neighbouring `chest ... open` graphics record: it no longer blocks or
 * accepts orders, but its open lid remains visible on the map.
 */
export const OpenedChest = defineComponent<{
  /** The open `[GfxLandscape]` record, or the closed record as a graceful fallback for partial content. */
  gfxIndex?: number;
}>('OpenedChest', 'economy');

/**
 * A settler's pending "open that chest" order - the `openChest` command's en-route marker. The settler
 * walks to the chest's work cell under a normal `PlayerOrder`, then the open-chest atomic's effect hands
 * out the contents. Dropped when the walk fails, a need interrupts it, or the chest is gone.
 */
export const OpenChestOrder = defineComponent<{ chest: Entity }>('OpenChestOrder', 'settlers');
