import type { MapModel } from '../../model/index.js';
import type { HeadquartersTest } from '../../players/starts.js';
import { scriptIndex } from '../../rules/script/used-by.js';
import type { Check } from '../checker.js';
import { firstSteps, seatChecks } from './players.js';
import { keptRows, matchEnding, ruleTraps, unusedThings } from './rules.js';
import { description, missingTranslations } from './texts.js';

/** What the editor's own checks read of the content. */
export interface CheckContent {
  readonly isHeadquarters: HeadquartersTest;
}

/** The editor's own checks of `model`'s main map, run on the page; the game's stages and the checks
 *  of the ground run in the check worker. */
export function mapChecks(model: MapModel, content: CheckContent): Check<MapModel>[] {
  const index = scriptIndex(model.main);
  return [
    firstSteps,
    seatChecks(index, content.isHeadquarters),
    matchEnding,
    ruleTraps(index),
    unusedThings(index),
    keptRows,
    description,
    missingTranslations(model),
  ];
}
