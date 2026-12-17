/** How the construction catalogue lists its entries, which the player's settings keep across games. */
export const CATALOGUE_VIEWS = ['grid', 'list'] as const;
export type CatalogueView = (typeof CATALOGUE_VIEWS)[number];
export const DEFAULT_CATALOGUE_VIEW: CatalogueView = 'grid';

export function parseCatalogueView(value: unknown): CatalogueView {
  return CATALOGUE_VIEWS.find((view) => view === value) ?? DEFAULT_CATALOGUE_VIEW;
}
