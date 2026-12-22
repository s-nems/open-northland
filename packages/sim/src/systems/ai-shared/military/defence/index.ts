// The seat defending itself. The autonomous HAI exposes only `HAI_Disable*`, so the shape and the radii
// here are approximations.

export { alarmOrders } from './alarm.js';
export {
  assessSeatThreat,
  DEFEND_DANGER_THRESHOLD,
  desperateZones,
  type Intruder,
  isDesperate,
  type SeatThreat,
  soldiersWanted,
  unitDanger,
  type ZoneThreat,
} from './danger.js';
export { enlistOrders } from './enlist.js';
export {
  type IntruderAnswer,
  type IntruderAnswers,
  intruderAnswers,
  type ScoutChase,
} from './intruder-answers.js';
export {
  disbandMilitia,
  MILITIA_HOLD_TICKS,
  MILITIA_PER_ZONE_MAX,
  musterMilitia,
  SCOUT_CHASE_HOLD_TICKS,
  SCOUT_CHASERS_PER_SCOUT,
} from './militia.js';
export {
  MAP_AI_DEFENCE_REACH_POINTS,
  MAP_AI_PEACE_ARCHERS_PER_CLASS,
  mannedTowers,
  TOWER_GARRISON_ARCHERS,
  type TowerCrewRule,
  towerPostOrders,
} from './posts.js';
export { sortieOrders } from './sortie.js';
export {
  ALARM_MARGIN_NODES,
  ALARM_STAND_DOWN_MARGIN_NODES,
  type EnemyFire,
  enemyFire,
  enemyPosts,
  raidOnTheSettlement,
  type Shooter,
  seatRaiders,
  seatVehicleThreats,
  THREAT_STAND_DOWN_MARGIN_NODES,
  threatWatchNodes,
} from './threat.js';
