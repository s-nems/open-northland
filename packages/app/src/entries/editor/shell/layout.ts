/** The tool panel beside the map, in design px of the frame: one width for every stage, which the author
 *  drags at its inner edge. Editor design values. */
export const PANEL_DEFAULT_PX = 420;
const PANEL_MIN_PX = 300;
/** The map keeps this much of the frame beside the widest panel, so its edge stays in reach. */
const VIEW_MIN_PX = 120;
/** What one arrow key on the panel's edge moves it by. */
export const PANEL_KEY_STEP_PX = 40;
/** While the map is armed it takes at least this share of the frame, and below this frame width the rule
 *  list steps aside meanwhile. */
export const ARMED_VIEW_SHARE = 0.5;
export const ARMED_LIST_ASIDE_PX = 1700;
/** A map view narrower than this starts its minimap small and its legend folded. */
export const NARROW_VIEW_PX = 400;

/** A panel width the frame allows: the panel keeps its minimum and the map its own. */
export function clampPanelWidth(width: number, frameWidth: number): number {
  return Math.max(PANEL_MIN_PX, Math.min(width, frameWidth - VIEW_MIN_PX));
}
