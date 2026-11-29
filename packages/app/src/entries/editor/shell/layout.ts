import type { StageId } from '@open-northland/editor/model';

/** The tool panel beside the map, in design px of the frame: one width for every stage, which the author
 *  drags at its inner edge. Editor design values. */
export const PANEL_DEFAULT_PX = 420;
const PANEL_MIN_PX = 300;
/** The panel's frame line on either side. */
const PANEL_BORDERS_PX = 2;
/** The map keeps this much of the frame beside the widest panel, so its edge stays in reach. */
const VIEW_MIN_PX = 120;
/** What one arrow key on the panel's edge moves it by. */
export const PANEL_KEY_STEP_PX = 40;
/** While the map is armed it takes at least this share of the frame, and below this frame width the rule
 *  list steps aside meanwhile. */
export const ARMED_VIEW_SHARE = 0.5;
export const ARMED_LIST_ASIDE_PX = 1700;
/** A map view narrower than this starts its legend folded. */
export const NARROW_VIEW_PX = 400;
/** The Reguły stage's two columns at their least: the rule list, wide enough for its five tabs in one
 *  row in every language, and what is opened beside it. */
export const RULES_LIST_MIN_PX = 456;
export const RULES_OPENED_MIN_PX = 380;
/** The Reguły panel holds both columns side by side, never one under the other. */
const RULES_PANEL_MIN_PX = RULES_LIST_MIN_PX + RULES_OPENED_MIN_PX + PANEL_BORDERS_PX;

/** The Gracze stage's two columns at their least: the list of players, and what is selected beside it. */
export const PLAYERS_LIST_MIN_PX = 264;
export const PLAYERS_DETAIL_MIN_PX = 424;
/** The Gracze panel holds both columns side by side, never one under the other. */
const PLAYERS_PANEL_MIN_PX = PLAYERS_LIST_MIN_PX + PLAYERS_DETAIL_MIN_PX + PANEL_BORDERS_PX;

/** The least panel width of `stage`; `listAside` while its rule list steps aside for an armed map. */
export function panelMinimum(stage: StageId | undefined, listAside: boolean): number {
  if (stage === 'rules' && !listAside) return RULES_PANEL_MIN_PX;
  if (stage === 'players') return PLAYERS_PANEL_MIN_PX;
  return PANEL_MIN_PX;
}

/** A panel width the frame allows: the panel keeps its `least`, then the map its own minimum. */
export function clampPanelWidth(width: number, frameWidth: number, least = PANEL_MIN_PX): number {
  return Math.max(least, Math.min(width, frameWidth - VIEW_MIN_PX));
}
