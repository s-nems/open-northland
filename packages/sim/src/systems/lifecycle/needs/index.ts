export { carriesNeeds, settlerCarriesNeeds } from './drain-class.js';
export {
  beginDrink,
  DRINK_IN_PLACE_LEVEL,
  drinkDueOnTheWay,
  drinkPressingDraughts,
  drinkPressingDraughtsUnseen,
  drinkSip,
  stoppingDraughtFor,
  stopToDrink,
} from './draughts.js';
export {
  mutNeeds,
  NEED_BAND_THRESHOLDS,
  needLevel,
  needLevels,
} from './levels.js';
export {
  applyNeedUnits,
  clampNeed,
  NEED_CRITICAL_THRESHOLD,
  NEED_CRITICAL_UNITS,
  NEED_DRAIN_UNITS_PER_TICK,
  NEED_DRIVE_THRESHOLD,
  NEED_DRIVE_UNITS,
  NEED_OVERFILL_FLOOR,
  NEED_OVERFILL_UNITS,
  NEED_RESERVE_UNITS,
  NEED_SATED_THRESHOLD,
  NEED_SATED_UNITS,
  needBar,
} from './scale.js';
export {
  AI_NEED_REFILL_TURNS,
  chargeBarefootStep,
  isNearDeath,
  NEED_INIT_SPREAD_UNITS,
  needsSystem,
  REGENERATION_HITPOINTS_PER_TICK,
  rollInitialNeed,
  STARVATION_HITPOINTS_PER_TICK,
  sateEveryNeed,
} from './system.js';
