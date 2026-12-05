import { ContentName } from '@open-northland/data';
import { z } from 'zod';

/** The stage an absent `stage` of a building stands for: its look's first. */
export const FIRST_BUILDING_STAGE = 0;

/** The format's own bound of a stage, above every look's stage count. */
const MAX_BUILDING_STAGE = 255;

/** A stage of a look, counted from 0: the record levels that draw the look's type, in ascending order. */
export const BuildingStage = z.number().int().min(FIRST_BUILDING_STAGE).max(MAX_BUILDING_STAGE);

/**
 * How a document names a building, on a unit and on a line alike: its house type, the set its look
 * comes from, the look's variant where the set has several looks of the type, and the look's stage.
 * Nothing but an absent `stage` has a default.
 */
export const buildingIdentity = {
  houseType: ContentName,
  set: ContentName,
  variant: ContentName.optional(),
  stage: BuildingStage.optional(),
};
