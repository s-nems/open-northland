/** The game minimap's sizes, smallest first; the minimap's layout gives each its width. */
export const MINIMAP_SIZES = ['s', 'm', 'l', 'xl', 'xxl'] as const;
export type MinimapSize = (typeof MINIMAP_SIZES)[number];
export const DEFAULT_MINIMAP_SIZE: MinimapSize = 'm';

export function parseMinimapSize(value: unknown): MinimapSize {
  return MINIMAP_SIZES.find((size) => size === value) ?? DEFAULT_MINIMAP_SIZE;
}
