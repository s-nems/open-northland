/**
 * The interface controls a script may highlight, by the name a map stores. Part of the map format: a
 * name stays once released, and a new control joins at the end. Which element each name marks is the
 * HUD's own (`packages/app/src/hud/highlights.ts`).
 */
export const UI_CONTROLS = [
  // The navigation beam.
  'buildMenu',
  'residents',
  'assistant',
  'statistics',
  'briefingBook',
  'relations',
  'knowledge',
  // The construction window's quick row.
  'roadTool',
  'palisadeTool',
  'gateTool',
  // The medallion of the settler or group panel that opens the orders ring.
  'settlerOrders',
  // The orders ring.
  'orderChangeProfession',
  'orderAssignWorkPlace',
  'orderAssignHome',
  'orderAssignBuildingSite',
  'orderMarry',
  'orderHaveBoy',
  'orderHaveGirl',
  'orderGoTo',
  'orderExplore',
  'orderErectSignpost',
] as const;

export type UiControl = (typeof UI_CONTROLS)[number];
