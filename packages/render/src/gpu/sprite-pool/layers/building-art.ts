import { finishedBuildingBobKeys } from '../../../data/sprites/index.js';
import type { BuildingLookBinding } from '../../../data/sprites/layered-bindings.js';
import { type SpriteSheet, sheetRevision } from '../../textures/sprite-sheet.js';
import { stepsOnWholeTicks } from './character.js';

/** What holds for all the building looks a sheet draws. */
export interface BuildingArt {
  /** {@link finishedBuildingBobKeys} of every look. */
  readonly finishedKeys: ReadonlySet<string>;
  /** Whether every frame time of the looks is a whole number of ticks. */
  readonly stepsOnWholeTicks: boolean;
}

const NO_KEYS: ReadonlySet<string> = new Set();
/** A binding that is one bob for every building. */
const PLAIN_ART: BuildingArt = { finishedKeys: NO_KEYS, stepsOnWholeTicks: true };

const artOfBinding = new WeakMap<
  BuildingLookBinding,
  { readonly revision: number; readonly art: BuildingArt }
>();

/** The building looks of `sheet` summed up, once per growth of the sheet. */
export function buildingArtOf(sheet: SpriteSheet): BuildingArt {
  const binding = sheet.bindings.building;
  if (typeof binding === 'number') return PLAIN_ART;
  const revision = sheetRevision(sheet);
  const known = artOfBinding.get(binding);
  if (known !== undefined && known.revision === revision) return known.art;
  const art: BuildingArt = {
    finishedKeys: finishedBuildingBobKeys(binding),
    // Look by look: the list of looks fills in place, so no memo may hold for it.
    stepsOnWholeTicks: binding.byLook.every(stepsOnWholeTicks),
  };
  artOfBinding.set(binding, { revision, art });
  return art;
}
