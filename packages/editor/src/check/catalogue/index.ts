import type { MapModel } from '../../model/index.js';
import type { BuildingHouse } from '../../objects/building-house.js';
import type { LinkRules } from '../../objects/links.js';
import type { MonsterTest } from '../../players/peoples.js';
import type { HeadquartersTest } from '../../players/starts.js';
import type { Check } from '../checker.js';
import { scopeIndexes } from './finding.js';
import { ignoredLinks } from './links.js';
import { staleMarks } from './marks.js';
import { firstSteps, foreignBuildings, planTraps, seatChecks } from './players.js';
import { endingFolderGone, type HouseTypeOf, matchEnding, ruleTraps, unusedThings } from './rules.js';
import { description, missingTranslations } from './texts.js';

/** What the editor's own checks read of the content. */
export interface CheckContent {
  readonly isHeadquarters: HeadquartersTest;
  /** What a building and a person are to a home or workplace link. */
  readonly links: LinkRules;
  /** The people whose building set `house` is of; undefined for a set every nation shares and for a
   *  house the content lacks. */
  readonly houseNation: (house: BuildingHouse) => string | undefined;
  readonly houseType: HouseTypeOf;
  readonly isMonster: MonsterTest;
}

/** The editor's own checks of `model`, run on the page: the players and rules of the main map and of
 *  each sub-map, how the match ends and the map's texts; the game's stages and the checks of the
 *  ground run in the check worker. */
export function mapChecks(model: MapModel, content: CheckContent): Check<MapModel>[] {
  const indexOf = scopeIndexes();
  return [
    firstSteps,
    seatChecks(indexOf, content.isHeadquarters),
    foreignBuildings(content.houseNation, content.isMonster),
    planTraps,
    matchEnding,
    endingFolderGone,
    ruleTraps(indexOf, content.houseType),
    unusedThings(indexOf),
    ignoredLinks(content.links),
    description,
    missingTranslations(model),
    staleMarks,
  ];
}
