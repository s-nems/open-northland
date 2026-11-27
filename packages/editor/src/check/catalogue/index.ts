import type { MapModel } from '../../model/index.js';
import type { HeadquartersTest } from '../../players/starts.js';
import type { Check } from '../checker.js';
import { scopeIndexes } from './finding.js';
import { firstSteps, seatChecks } from './players.js';
import { keptRows, matchEnding, ruleTraps, unusedThings } from './rules.js';
import { description, missingTranslations } from './texts.js';

/** What the editor's own checks read of the content. */
export interface CheckContent {
  readonly isHeadquarters: HeadquartersTest;
}

/** The editor's own checks of `model`, run on the page: the players and rules of the main map and of
 *  each sub-map, how the match ends and the map's texts; the game's stages and the checks of the
 *  ground run in the check worker. */
export function mapChecks(model: MapModel, content: CheckContent): Check<MapModel>[] {
  const indexOf = scopeIndexes();
  return [
    firstSteps,
    seatChecks(indexOf, content.isHeadquarters),
    matchEnding,
    ruleTraps(indexOf),
    unusedThings(indexOf),
    keptRows,
    description,
    missingTranslations(model),
  ];
}
