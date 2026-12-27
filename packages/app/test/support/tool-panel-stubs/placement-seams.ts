import type { PlacementSeams } from '../../../src/hud/tool-panel/placement.js';

/** Open ground with nothing on it: every building and wall fits, no road does and no gate cuts in. */
export const OPEN_GROUND: Omit<PlacementSeams, 'enqueue' | 'screenToTile' | 'tribe' | 'owner'> = {
  canPlaceAt: () => true,
  canPlacePalisadeAt: () => true,
  palisadeBuiltAt: () => false,
  palisadeAnswersKey: () => '',
  palisadeGateProbe: () => null,
  palisadeGateSites: () => ({ key: '', has: () => false, highlight: [], centerFor: () => null }),
  canPlaceRoadAt: () => false,
  roadBuiltAt: () => false,
  roadAnswersKey: () => '',
  ownRoadSiteAt: () => null,
  wallPiecesOf: () => [],
};
