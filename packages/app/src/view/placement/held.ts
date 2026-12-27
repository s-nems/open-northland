import type { ToolPanelController } from '../../hud/tool-panel/index.js';

/** Whether a building, a wall or a road is held for placing, when the pointer means no entity under it. */
export function isPlacing(
  controller: Pick<ToolPanelController, 'placementBuilding' | 'palisadeGfxIndex' | 'roadActive'>,
): boolean {
  return (
    controller.placementBuilding() !== null ||
    controller.palisadeGfxIndex() !== null ||
    controller.roadActive()
  );
}
