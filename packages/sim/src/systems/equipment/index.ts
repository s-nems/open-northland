// Worn-equipment effects and wear - a leaf module (imports only components/core/stores) so movement,
// production, and the settler drives can all read worn bonuses and spend items without an import cycle.

export {
  type CarriedDraught,
  draughtFor,
  spendSip,
  woundBearer,
} from './draughts.js';
export {
  BARE_HANDS_WORK_FACTOR_PCT,
  carriedStepTicksSaved,
  type DealtBlow,
  damageDealtBy,
  damageTakenBy,
  frostOnHitPctOf,
  isCraftingOperator,
  toolProductionBonusPct,
  toolWorkFactorPct,
} from './effects.js';
export { applyEquipWear, isWornAtMost, wearStepOf, wearWornBoots, wearWornTool } from './wear.js';
