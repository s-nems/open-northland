import type { StageId } from '@open-northland/editor/model';

/** A stage's frame (UI.md "Shell"): a tool panel beside the map, or a workspace with the map as a pane. */
export type StageLayout = 'side' | 'wide';

/** Where the open stage's map stands: beside a side panel, or a wide stage's pane, open or closed. */
export type PaneState = 'side' | 'open' | 'closed';

export const STAGE_LAYOUT: Readonly<Record<StageId, StageLayout>> = {
  terrain: 'side',
  objects: 'side',
  players: 'side',
  rules: 'wide',
  texts: 'wide',
  check: 'side',
};

/** Design px of a side stage's tool panel (M0-D2). Editor design values. */
const SIDE_PANEL_PX = 420;
const OBJECTS_PANEL_PX = 320;

export function sidePanelWidth(stage: StageId): number {
  return stage === 'objects' ? OBJECTS_PANEL_PX : SIDE_PANEL_PX;
}

/** The wide layout's map pane (UI.md "Shell"), in design px of the frame. Editor design values. */
const PANE_DEFAULT_SHARE = 0.3;
const PANE_MIN_PX = 260;
const WORKSPACE_MIN_PX = 620;
/** What one arrow key on the splitter moves it by. */
export const PANE_KEY_STEP_PX = 40;
/** From this frame width the Rules pane starts open; below it the rule list needs the room. */
const RULES_PANE_OPEN_FROM_PX = 1500;
/** While the map is armed the pane takes at least this share of the frame, and below this frame width
 *  the rule list steps aside meanwhile (UI.md "Toasts and the trail"). */
export const ARMED_PANE_SHARE = 0.5;
export const ARMED_LIST_ASIDE_PX = 1700;
/** A map view narrower than this starts its minimap small and drops the view bar's title, so the bar's
 *  toggles keep to one line in a narrow pane. */
export const NARROW_VIEW_PX = 400;

/** A pane width the frame allows: the pane keeps its minimum and the workspace keeps its own. */
export function clampPaneWidth(width: number, frameWidth: number): number {
  return Math.max(PANE_MIN_PX, Math.min(width, frameWidth - WORKSPACE_MIN_PX));
}

export function defaultPaneWidth(frameWidth: number): number {
  return clampPaneWidth(frameWidth * PANE_DEFAULT_SHARE, frameWidth);
}

/** Whether a wide stage opens with its map pane shown, before the author shows or hides it. */
export function paneStartsOpen(stage: StageId, frameWidth: number): boolean {
  return stage === 'rules' && frameWidth >= RULES_PANE_OPEN_FROM_PX;
}
