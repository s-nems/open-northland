/** The view bar's layers that draw from the map alone (UI.md "View layers"), in the bar's order, apart
 *  from their drawing so the bar's DOM needs no Pixi. */
export const VIEW_LAYERS = ['grid', 'heights', 'flat'] as const;
export type ViewLayerId = (typeof VIEW_LAYERS)[number];

/** „Siatka” draws no outline below this zoom: a hex is then under 12 px wide (34 px × 35 %). An editor
 *  design value. */
export const GRID_FROM_ZOOM = 0.35;
/** „Wysokości” numbers its cells from this zoom. An editor design value. */
export const HEIGHT_NUMBERS_FROM_ZOOM = 1.5;
