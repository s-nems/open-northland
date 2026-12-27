import type { ContentSet } from '@open-northland/data';
import { ownerPlayerOf } from '@open-northland/world/game/snapshot/index';
import { pickableSeat } from '@open-northland/world/game/viewer-seat';
import { type BuildingHoverContext, buildingHoverModel } from '../../hud/hover-card/building.js';
import type { HoverOwnerContext } from '../../hud/hover-card/owner.js';
import { palisadeHoverModel, wallHovers } from '../../hud/hover-card/palisade.js';
import { type SettlerHoverContext, settlerHoverModel } from '../../hud/hover-card/settler.js';
import { vehicleHoverModel } from '../../hud/hover-card/vehicle.js';
import type { UnitControls } from '../unit-controls/index.js';
import type { WorldHoverOptions } from '../world-hover.js';

/**
 * What the card of a hovered entity says, for the viewer `owners` describes. A building's card reads
 * content alone: names, store slots and construction bills. No species filter, so a farm's herd is one of
 * its store lines, as the original's card lists it; the details panel filters it out only because its own
 * Production window already counts the herd.
 */
export function createHoverModels(
  content: Pick<ContentSet, 'buildings' | 'goods'>,
  panel: UnitControls['panelModelContext'],
  owners: HoverOwnerContext,
): Pick<
  WorldHoverOptions,
  'buildingModel' | 'settlerModel' | 'vehicleModel' | 'palisadeModel' | 'wallHovers' | 'selectable'
> {
  const settler: SettlerHoverContext = { ...panel, ...owners };
  const building: BuildingHoverContext = { buildings: content.buildings, goods: content.goods, ...owners };
  return {
    buildingModel: (snapshot, entityId) => buildingHoverModel(snapshot, entityId, building),
    settlerModel: (snapshot, entityId) => settlerHoverModel(snapshot, entityId, settler),
    vehicleModel: (snapshot, entityId) => vehicleHoverModel(snapshot, entityId, settler),
    palisadeModel: (snapshot, entityId) => palisadeHoverModel(snapshot, entityId, building),
    wallHovers: (entity) => wallHovers(entity, building),
    selectable: (entity) => {
      const owner = ownerPlayerOf(entity);
      const seat = pickableSeat(owners.viewer);
      return owner !== undefined && (seat === null || owner === seat);
    },
  };
}
