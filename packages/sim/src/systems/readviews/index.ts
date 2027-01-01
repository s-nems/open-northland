// Pure projections of the immutable `content` into the rule tables systems consult; a view adds no
// mechanic of its own. `./equip-pick.ts` reads world and terrain for the pick menu, and `./people/` reads
// what a settler is (its played identity, role and stage) off its components.

export {
  ATOMIC_EVENT_CHANNEL,
  ATOMIC_EVENT_TYPE_ATTACK,
  ATOMIC_EVENT_TYPE_MOVE_FORWARD,
  atomicAnimationByName,
  atomicEventChannelDelta,
  atomicEventFrame,
  atomicEventFrames,
  boundAnimalAtomicAnimation,
  eventTick,
  isInterruptibleAtomic,
  isStrokeCountedAtomic,
  isTransformAtomic,
} from './animations.js';
export {
  type BuildingCombatClass,
  buildingCombatClass,
  HEADQUARTERS_BUILDING_ID,
  isBarracks,
  isBarracksOrFoundation,
  isBarracksType,
  isFinishedPrayerSite,
  isLowPriorityBuildingTarget,
  isSchoolType,
  isTempleFuel,
  isWallBuilding,
  prayerSiteOf,
  ranksWithTowers,
  templeFuelGoods,
  templeFuelSlotOf,
} from './buildings.js';
export {
  ARMOR_MAIN_TYPE,
  armorMaterialOf,
  isAreaWeapon,
  isRangedWeapon,
  isSiegeWeapon,
  weaponClassOf,
} from './classes/index.js';
export {
  ARMOR_MATERIAL,
  armorGoodsByProtection,
  armorMaterialForClass,
  armorMaterialForGood,
  MONSTER_DAMAGE_COLUMN,
  WEAPON_MAIN_TYPE,
  WILDLIFE_DAMAGE_COLUMN,
  weaponDamageVsMaterial,
  weaponDamageVsMonster,
  weaponDamageVsWildlife,
  weaponGoodsByStrength,
  weaponKey,
} from './combat.js';
export { houseBow, shelterCapacityOf, sheltersOnAlarm } from './defence.js';
export {
  canEquipCategory,
  type EquipPickEntry,
  type EquipSelectionPick,
  equipPickList,
  equipPicksForSelection,
  heroMayCarry,
  heroMayChangeSlot,
  mayChangeEquipment,
  mayChangeEquipSlot,
} from './equip-pick.js';
export { edibleGoodFormOf, exportedGoodForm, foldDishes, isEdibleFoodIn, isFood, isFoodIn } from './food.js';
export {
  type HouseKey,
  houseHitpointsOf,
  houseLookOf,
  houseNationOf,
  houseTopStage,
  NO_LOOK,
  placingHouse,
  type StandingHouseFields,
  standingHouse,
  startableHouses,
} from './house.js';
export {
  hunterJobType,
  isCarrierJobRow,
  isDruidJob,
  isFighterJob,
  isFighterJobOfRows,
  isFisherJob,
  isHeroJob,
  isHeroJobOfRows,
  isHunterJob,
  isLoaderJob,
  isLoaderJobOfRows,
  isScoutJob,
  isSoldierJob,
  isSoldierJobOfRows,
  isTraderJob,
  type JobRows,
  jobChangesProduction,
  jobIgnoresHomeHouse,
  jobNeedsReligion,
  jobNeedsWorkHouse,
  scoutJobType,
  soldierProfession,
} from './jobs.js';
export {
  firstLandscapeGfxOf,
  MEAT_LANDSCAPE_SLUG,
} from './landscape.js';
export { heldWeaponGood } from './people/facts.js';
export {
  playedClass,
  playedJobOf,
  settlerIdentity,
  trySettlerIdentity,
} from './people/identity.js';
export { playedIdentity } from './people/played-identity.js';
export {
  isAnimalForm,
  isBattleFighter,
  isControlledAnimal,
  isFighter,
  isHero,
  isMonster,
  isSoldier,
} from './people/roles.js';
export { hasNoTrade, heldJobOf, personJobOf, stageOf } from './people/stage.js';
export { productionAtomic } from './production-atomic.js';
export {
  defaultStance,
  isMilitaryMode,
  keepsAnchor,
  MILITARY_MODE,
  type MilitaryMode,
  seatStrikesBackUnarmed,
  stanceFights,
  stanceMode,
} from './stances.js';
export {
  angryGameTimeOf,
  animalBabyHitpoints,
  animalCannotBeAttacked,
  animalHitpoints,
  animalRecord,
  declaresNoTrades,
  hasMonsterHide,
  herdParams,
  ignoresHousesAnimal,
  isAggressiveAnimal,
  isAnimalTribe,
  isCatchableAnimal,
  isHuntablePrey,
  isLivestockWorkplaceType,
  isMonsterTribe,
  isPlayableTribe,
  isProvokableAnimal,
  isYoungAnimalJob,
  livestockGoodOfTribe,
  livestockSpeciesGoods,
  livestockTribeOfGood,
  locomotionOf,
  mayAttack,
  mayHunt,
  playableTribes,
  slayAtomicOfSpecies,
  speciesOf,
  stayPointRangeOf,
} from './tribes/index.js';
export {
  isShipVehicle,
  isSiegeVehicle,
  isWarship,
  vehicleHouseOfGood,
} from './vehicles.js';
