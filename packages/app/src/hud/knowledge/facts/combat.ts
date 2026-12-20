import { VIKING } from '@open-northland/content/catalog/buildings';
import { FRANK, SARACEN } from '@open-northland/content/catalog/civilizations';
import {
  CLOSED_GATE_LOGIC_ID,
  POST_STRENGTH,
  playerWallRow,
  STONE_PIECE_STRENGTH,
  scaledWallRules,
  WALL_LOGIC_ID,
  wallConstructionBill,
} from '@open-northland/content/map/palisade-rows';
import { hexDistanceBetween, STONE_CLOSED_GATE_LOGIC_ID, STONE_WALL_LOGIC_ID } from '@open-northland/data';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import {
  coinDrillCoinsOf,
  coinDrillPointsOf,
  coinDrillServedTicksOf,
} from '@open-northland/world/game/coin-drill';
import type { KnowledgeBase } from '@open-northland/world-view/knowledge/model';
import { buildingHitpoints } from '../base.js';
import {
  CAP_POINTS,
  type CombatTarget,
  combatTargets,
  DEFENSE_TAKEN_PCT,
  HIT_DIRECTION,
  hitsToKill,
  landed,
  STRENGTH_PCT,
  type TargetId,
  takesStrengthAmulet,
} from '../combat.js';
import {
  buildingOf,
  DIAGONAL_STEP_COST,
  diagonal,
  duration,
  type Fact,
  type FactReader,
  type FactValue,
  oneDecimal,
  PERCENT,
  seconds,
  stockOf,
  twoDecimals,
  vehicleOf,
  weaponRow,
  whole,
} from './reader.js';

/** The fight points the articles' sample rows stand on. */
const FIGHT_SAMPLE_POINTS = [10, 25, 50, 75] as const;

const AIM_SAMPLE_POINTS = 50;

/** The fight points the article samples a slowed fight gain at. */
const GAIN_SAMPLE_POINTS = 50;

const STONE_SAMPLE_HITS = [0, 25, 50] as const;

/** The value the fight-experience table shows a blow of. */
const SAMPLE_BLOW = 1000;

/** Full fight experience in the counter's stored units, which the sim's raises read. */
const CAP_UNITS = systems.fightUnitsOfPoints(CAP_POINTS);

/** A blow-time rate as points per second of attack clip. */
const pointsPerSecond = (rate: { readonly points: number; readonly seconds: number }): number =>
  rate.points / rate.seconds;

function targetOf(base: KnowledgeBase, id: TargetId): CombatTarget | undefined {
  return combatTargets(base).find((target) => target.id === id);
}

function hitOf(base: KnowledgeBase, tribe: number, id: string, targetId: TargetId): FactValue {
  const weapon = weaponRow(base, tribe, id);
  const target = targetOf(base, targetId);
  return weapon === undefined || target === undefined ? undefined : landed(weapon, target);
}

const clipOfWeapon = (base: KnowledgeBase, tribe: number, id: string): FactValue => {
  const ticks = weaponRow(base, tribe, id)?.clipTicks;
  return ticks === undefined || ticks === null ? undefined : seconds(ticks);
};

/** A ranged weapon's standoff, the band's far edge a chaser closes to. */
function standoffOf(base: KnowledgeBase, tribe: number, id: string): FactValue {
  const weapon = weaponRow(base, tribe, id);
  return weapon === undefined ? undefined : systems.rangedStandoff(weapon.minRange, weapon.maxRange);
}

export const WEAPON_FACTS: Readonly<Record<string, Fact>> = Object.fromEntries(
  (
    [
      ['hunterBow', 'hunter_bow'],
      ['catapult', 'catapult'],
      ['shortBow', 'short_bow'],
      ['longBow', 'long_bow'],
      ['heroBow', 'hero_bow'],
    ] as const
  ).flatMap(([name, id]) => [
    [`${name}.min`, whole((base) => weaponRow(base, VIKING, id)?.minRange)],
    [`${name}.max`, whole((base) => weaponRow(base, VIKING, id)?.maxRange)],
  ]),
);

const towerMax = (id: string): Fact =>
  whole((base) => {
    const max = weaponRow(base, VIKING, id)?.maxRange;
    return max === undefined ? undefined : systems.postedBowReach(base.content, max);
  });

const standoff = (id: string): Fact => whole((base) => standoffOf(base, VIKING, id));

const hit = (tribe: number, id: string, target: TargetId): Fact =>
  whole((base) => hitOf(base, tribe, id, target));

const killedBy = (damage: FactReader, hitpoints: FactReader) =>
  whole((base) => {
    const blow = damage(base);
    const pool = hitpoints(base);
    return blow === undefined || pool === undefined ? undefined : (hitsToKill(blow, pool) ?? undefined);
  });

const catapultHp: FactReader = (base) => vehicleOf(base, 'catapult')?.hitpoints;

const catapultStone =
  (target: TargetId): FactReader =>
  (base) =>
    hitOf(base, VIKING, 'catapult', target);

function stoneSeconds(base: KnowledgeBase, hitpoints: FactValue): FactValue {
  const blow = catapultStone('building')(base);
  const clip = clipOfWeapon(base, VIKING, 'catapult');
  if (blow === undefined || clip === undefined || hitpoints === undefined) return undefined;
  const hits = hitsToKill(blow, hitpoints);
  return hits === null ? undefined : hits * clip;
}

const buildingHp = (base: KnowledgeBase, id: string, tribe: number = VIKING): FactValue => {
  const row = buildingOf(base, id);
  return row === undefined ? undefined : (buildingHitpoints(row, tribe) ?? undefined);
};

export const FIGHT_FACTS: Readonly<Record<string, Fact>> = Object.fromEntries(
  FIGHT_SAMPLE_POINTS.flatMap((points) => {
    const units = systems.fightUnitsOfPoints(points);
    const blow = systems.withFightExperience(SAMPLE_BLOW, units);
    return [
      [`fight.factor.${points}`, twoDecimals(blow / SAMPLE_BLOW)],
      [`fight.blow.${points}`, whole(blow)],
      [`fight.taken.${points}`, twoDecimals(systems.withTakenBonuses(SAMPLE_BLOW, units) / SAMPLE_BLOW)],
    ];
  }),
);

const shotsPerSeat = TICKS_PER_SECOND / systems.SHELTER_SHOT_PERIOD_TICKS;

const shelterShots = (base: KnowledgeBase, id: string): FactValue => {
  const seats = buildingOf(base, id)?.shelterCapacity;
  return seats === undefined ? undefined : seats * shotsPerSeat;
};

/** The farthest a stray shot of a shooter of aim `skill` (a bowman's fight points, a catapult's landed hits)
 *  strikes from its mark over `range` nodes: the highest roll's spread on both axes at once, in hexes. */
function strayReach(range: number, skill: number): number {
  const side = systems.widestScatterOffset(systems.widestMarksmanSpread(range, skill));
  return hexDistanceBetween(0, 0, side, side);
}

/** The viking towers, whose posts shoot farthest from where their men stand. */
const VIKING_TOWERS = ['tower_00', 'tower_01'] as const;

/** The farthest a posted long bow shoots from where its man stands: its reach from the tower's nearest wall
 *  plus the widest tower's span, the distance its scatter grows with. */
const longestBowShot = (base: KnowledgeBase): FactValue => {
  const max = weaponRow(base, VIKING, 'long_bow')?.maxRange;
  if (max === undefined) return undefined;
  let span = 0;
  for (const id of VIKING_TOWERS) {
    const buildingType = buildingOf(base, id)?.typeId;
    if (buildingType !== undefined)
      span = Math.max(
        span,
        systems.houseSpan(base.content, systems.placingHouse(base.content, buildingType, VIKING)),
      );
  }
  return systems.postedBowReach(base.content, max) + span;
};

const strayFact = (range: FactReader, skill: number): Fact =>
  whole((base) => {
    const reach = range(base);
    return reach === undefined ? undefined : strayReach(reach, skill);
  });

const weaponMax =
  (id: string): FactReader =>
  (base) =>
    weaponRow(base, VIKING, id)?.maxRange;

/** The fewest fight points past which no shot strays, whatever a bow's range. */
const steadyPoints: FactReader = (base) => {
  const range = longestBowShot(base);
  if (range === undefined) return undefined;
  let points = 0;
  while (strayReach(range, points) > 0) points++;
  return points;
};

export const AIM_FACTS: Readonly<Record<string, Fact>> = {
  'aim.spreadShort': strayFact(weaponMax('short_bow'), 0),
  'aim.spreadLong': strayFact(weaponMax('long_bow'), 0),
  'aim.spreadTower': strayFact(longestBowShot, 0),
  'aim.noSpreadPoints': whole(steadyPoints),
  ...Object.fromEntries(
    STONE_SAMPLE_HITS.map((hits) => [`stone.spread.${hits}`, strayFact(weaponMax('catapult'), hits)]),
  ),
};

const wallRules = (base: KnowledgeBase, id: string, scale: number) => {
  const row = base.content.landscape.find((type) => type.id === id);
  const wall = row === undefined ? undefined : playerWallRow(row);
  return wall === undefined ? undefined : scaledWallRules(wall, scale);
};

const segmentRules = (base: KnowledgeBase) => wallRules(base, WALL_LOGIC_ID, POST_STRENGTH);

const gateRules = (base: KnowledgeBase) =>
  wallRules(base, CLOSED_GATE_LOGIC_ID, systems.GATE_SPAN_OFFSETS.length);

const stoneWallRules = (base: KnowledgeBase) => wallRules(base, STONE_WALL_LOGIC_ID, STONE_PIECE_STRENGTH);
const stoneGateRules = (base: KnowledgeBase) =>
  wallRules(base, STONE_CLOSED_GATE_LOGIC_ID, STONE_PIECE_STRENGTH);

/** How much of `goodId` a stone piece of `role` costs; 0 when its bill names none. */
const stoneBill = (role: 'wall' | 'gateClosed', goodId: string): number =>
  wallConstructionBill({ role, material: 'stone' }).find((line) => line.goodId === goodId)?.amount ?? 0;

/** What one blow of a weapon takes off a wall, by the name the walls' table reads it under. */
const WALL_WEAPONS = [
  ['catapult', VIKING, 'catapult'],
  ['hero', VIKING, 'hero_sword'],
  ['ironSpear', VIKING, 'iron_spear'],
  ['longSword', VIKING, 'long_sword'],
  ['shortSword', VIKING, 'short_sword'],
  ['woodenSpear', VIKING, 'wooden_spear'],
  ['longBow', VIKING, 'long_bow'],
  ['shortBow', VIKING, 'short_bow'],
  ['fist', VIKING, 'fist'],
] as const;

const wallBlow = (base: KnowledgeBase, tribe: number, id: string): FactValue =>
  hitOf(base, tribe, id, 'building');

/** A blow under the Amulet of Strength, raised as the sim raises it. */
const strongWallBlow = (tribe: number, id: string): Fact =>
  whole((base) => {
    const blow = wallBlow(base, tribe, id);
    return blow === undefined ? undefined : systems.withDealtBonuses(blow, 0, STRENGTH_PCT);
  });

export const WALL_FACTS: Readonly<Record<string, Fact>> = {
  'wall.segmentHp': whole((base) => segmentRules(base)?.maxHitpoints),
  'wall.gateHp': whole((base) => gateRules(base)?.maxHitpoints),
  'wall.segmentRepair': whole((base) => segmentRules(base)?.repairPerStrike),
  'wall.gateRepair': whole((base) => gateRules(base)?.repairPerStrike),
  'stoneWall.wallHp': whole((base) => stoneWallRules(base)?.maxHitpoints),
  'stoneWall.wallRepair': whole((base) => stoneWallRules(base)?.repairPerStrike),
  'stoneWall.gateHp': whole((base) => stoneGateRules(base)?.maxHitpoints),
  'stoneWall.gateRepair': whole((base) => stoneGateRules(base)?.repairPerStrike),
  'stoneWall.wallStone': whole(stoneBill('wall', 'stone')),
  'stoneWall.gateStone': whole(stoneBill('gateClosed', 'stone')),
  'stoneWall.gateIron': whole(stoneBill('gateClosed', 'iron')),
  'wall.gateSegments': whole(systems.GATE_SPAN_OFFSETS.length),
  'wall.gateMinHealthPct': whole(systems.GATE_MIN_HEALTH_PCT),
  'wall.heroBow.blow': whole((base) => wallBlow(base, VIKING, 'hero_bow')),
  'wall.frankHeroBow.blow': whole((base) => wallBlow(base, FRANK, 'hero_bow')),
  // A building never aims at a wall, so its row shows only what a stray arrow takes.
  'wall.houseBow.blow': whole((base) => wallBlow(base, VIKING, 'house_bow')),
  ...Object.fromEntries(
    WALL_WEAPONS.flatMap(([name, tribe, id]) => {
      const blow: FactReader = (base) => wallBlow(base, tribe, id);
      const pool =
        (rules: typeof segmentRules): FactReader =>
        (base) =>
          rules(base)?.maxHitpoints;
      return [
        [`wall.${name}.blow`, whole(blow)],
        // A Catapult cannot take an Amulet of Strength, so its stones have no strong blow.
        ...(takesStrengthAmulet({ id })
          ? [[`wall.${name}.strongBlow`, strongWallBlow(tribe, id)] as const]
          : []),
        [`wall.${name}.segmentHits`, killedBy(blow, pool(segmentRules))],
        [`wall.${name}.gateHits`, killedBy(blow, pool(gateRules))],
        [
          `wall.${name}.segmentSeconds`,
          duration((base) => {
            const blows = blow(base);
            const hitpoints = pool(segmentRules)(base);
            const clip = clipOfWeapon(base, tribe, id);
            if (blows === undefined || hitpoints === undefined || clip === undefined) return undefined;
            const hits = hitsToKill(blows, hitpoints);
            return hits === null ? undefined : hits * clip;
          }),
        ],
      ];
    }),
  ),
};

/** What one blow of a weapon takes off a Catapult, by the name its table reads it under. */
const CATAPULT_FOES = [
  ['spear', VIKING, 'iron_spear'],
  ['longBow', VIKING, 'long_bow'],
  ['shortSword', VIKING, 'short_sword'],
  ['saracenShortSword', SARACEN, 'short_sword'],
  ['shortBow', VIKING, 'short_bow'],
  ['fist', VIKING, 'fist'],
] as const;

export const COMBAT_FACTS: Readonly<Record<string, Fact>> = {
  'shortBow.towerMax': towerMax('short_bow'),
  'longBow.towerMax': towerMax('long_bow'),
  'shortBow.standoff': standoff('short_bow'),
  'longBow.standoff': standoff('long_bow'),
  'heroBow.standoff': standoff('hero_bow'),
  'combat.fightCapPoints': whole(CAP_POINTS),
  'combat.fightCapFactor': twoDecimals(systems.withFightExperience(SAMPLE_BLOW, CAP_UNITS) / SAMPLE_BLOW),
  'combat.fightCapBlow': whole(systems.withFightExperience(SAMPLE_BLOW, CAP_UNITS)),
  'combat.sampleBlow': whole(SAMPLE_BLOW),
  'combat.fightDealtPct': whole(systems.FIGHT_EXPERIENCE_DEALT_PCT_AT_FULL),
  'combat.fightTakenPct': whole(systems.FIGHT_EXPERIENCE_TAKEN_PCT_AT_FULL),
  'combat.fightTakenFactor': twoDecimals(systems.withTakenBonuses(SAMPLE_BLOW, CAP_UNITS) / SAMPLE_BLOW),
  'combat.fightStrengthFactor': twoDecimals(
    systems.withDealtBonuses(SAMPLE_BLOW, CAP_UNITS, STRENGTH_PCT) / SAMPLE_BLOW,
  ),
  'combat.fightDefenseFactor': twoDecimals(
    systems.withTakenBonuses(SAMPLE_BLOW, CAP_UNITS, DEFENSE_TAKEN_PCT) / SAMPLE_BLOW,
  ),
  'combat.fightMeleePerSecond': twoDecimals(pointsPerSecond(systems.MELEE_BLOW_POINTS_RATE)),
  'combat.fightShotPerSecond': twoDecimals(pointsPerSecond(systems.SHOT_POINTS_RATE)),
  'combat.fightTakenPerSecond': twoDecimals(pointsPerSecond(systems.BLOW_TAKEN_POINTS_RATE)),
  'combat.fightGainSamplePoints': whole(GAIN_SAMPLE_POINTS),
  'combat.fightGainSamplePct': whole(
    (systems.slowedFightUnits(SAMPLE_BLOW, systems.fightUnitsOfPoints(GAIN_SAMPLE_POINTS)) * PERCENT) /
      SAMPLE_BLOW,
  ),
  'combat.fightGainAtFullPct': whole(systems.FIGHT_GAIN_PCT_AT_FULL),
  'combat.fightStructurePct': whole(
    (PERCENT * systems.STRUCTURE_BLOW_SHARE.numerator) / systems.STRUCTURE_BLOW_SHARE.denominator,
  ),
  'coinDrill.points': whole((base) => coinDrillPointsOf(base.content)),
  'coinDrill.limit': whole(systems.COIN_DRILL_LIMIT),
  'coinDrill.coins': whole((base) => coinDrillCoinsOf(base.content)),
  'coinDrill.termSeconds': oneDecimal((base) => {
    const ticks = coinDrillServedTicksOf(base.content);
    return ticks === undefined ? undefined : seconds(ticks);
  }),
  'combat.backSideFactor': twoDecimals(HIT_DIRECTION.backSide / PERCENT),
  'combat.behindFactor': twoDecimals(HIT_DIRECTION.behind / PERCENT),
  'combat.shieldPct': whole((base) => weaponRow(base, VIKING, 'short_sword')?.arrowBlockPct ?? undefined),
  'aim.basePct': whole(systems.trueShotPct(0)),
  'aim.samplePct': whole(systems.trueShotPct(AIM_SAMPLE_POINTS)),
  'stance.search': whole(systems.DEFEND_RADIUS_NODES),
  'stance.defendLeash': whole(systems.DEFEND_LEASH_NODES),
  'stance.ignoreLeash': whole(systems.IGNORE_LEASH_NODES),
  'stance.attackReturn': whole(systems.ATTACK_RETURN_SLACK_NODES),
  'stance.soldierAlarm': whole(systems.ALARM_SOLDIER_RADIUS_NODES),
  'stance.peopleAlarm': whole(systems.ALARM_PEOPLE_RADIUS_NODES),
  'stance.fleeMin': whole(systems.FLEE_STEP_NODES),
  'stance.fleeMax': whole(systems.FLEE_STEP_NODES * DIAGONAL_STEP_COST),
  'contest.radius': whole(systems.CONTESTED_GROUND_RADIUS_NODES),
  'contest.diagonal': whole(diagonal(systems.CONTESTED_GROUND_RADIUS_NODES)),
  'contest.siegeRadius': whole(systems.CONTESTED_SIEGE_RADIUS_POINTS),
  'peace.keepOut': whole(systems.PEACE_KEEP_OUT_RADIUS_NODES),
  'peace.noticeFirstMinutes': whole(systems.PEACE_NOTICE_MINUTES[0]),
  'peace.noticeLastMinutes': whole(systems.PEACE_NOTICE_MINUTES[1]),
  'wall.gateEnemyNear': whole(systems.GATE_ENEMY_NEAR_POINTS),
  'wall.foundationEnemyNear': whole(systems.GATE_ENEMY_NEAR_POINTS),
  'shelter.hq': whole((base) => buildingOf(base, 'headquarters')?.shelterCapacity),
  'shelter.tower2': whole((base) => buildingOf(base, 'tower_01')?.shelterCapacity),
  'shelter.tower1': whole((base) => buildingOf(base, 'tower_00')?.shelterCapacity),
  'shelter.barracks': whole((base) => buildingOf(base, 'barracks')?.shelterCapacity),
  'shelter.shotsPerSeat': oneDecimal(shotsPerSeat),
  'shelter.hqShots': whole((base) => shelterShots(base, 'headquarters')),
  'shelter.tower2Shots': whole((base) => shelterShots(base, 'tower_01')),
  'shelter.tower1Shots': whole((base) => shelterShots(base, 'tower_00')),
  'shelter.barracksShots': whole((base) => shelterShots(base, 'barracks')),
  'shelter.range': whole((base) => weaponRow(base, VIKING, 'house_bow')?.maxRange),
  'arrow.vehicle': hit(VIKING, 'house_bow', 'vehicle'),
  'tower1.mead': whole((base) => stockOf(base, 'tower_00', 'mead')),
  'tower1.food': whole((base) => stockOf(base, 'tower_00', 'food_simple')),
  'tower1.weapon': whole((base) => stockOf(base, 'tower_00', 'bow_short')),
  'tower2.mead': whole((base) => stockOf(base, 'tower_01', 'mead')),
  'tower2.food': whole((base) => stockOf(base, 'tower_01', 'food_simple')),
  'tower2.weapon': whole((base) => stockOf(base, 'tower_01', 'bow_short')),
  'dragon.hitpoints': whole((base) => base.content.species.find((row) => row.id === 'dragon')?.hitpoints),
  'catapult.searchRadius': whole(systems.VEHICLE_SCAN_RADIUS_POINTS),
  'catapult.leash': whole(systems.VEHICLE_DEFENCE_LEASH_POINTS),
  'catapult.priorityReach': whole((base) => {
    const max = weaponRow(base, VIKING, 'catapult')?.maxRange;
    return max === undefined ? undefined : max + systems.VEHICLE_PRIORITY_REACH_POINTS;
  }),
  'catapult.bandMin': whole((base) => {
    const max = weaponRow(base, VIKING, 'catapult')?.maxRange;
    return max === undefined ? undefined : max - systems.APPROACH_BAND_DEPTH;
  }),
  'stone.vehicle': whole(catapultStone('vehicle')),
  'stone.vehicleKills': killedBy(catapultStone('vehicle'), catapultHp),
  'stone.tower1': killedBy(catapultStone('building'), (base) => buildingHp(base, 'tower_00')),
  'stone.tower2': killedBy(catapultStone('building'), (base) => buildingHp(base, 'tower_01')),
  'stone.hq': killedBy(catapultStone('building'), (base) => buildingHp(base, 'headquarters')),
  'stone.frankHq': killedBy(catapultStone('building'), (base) => buildingHp(base, 'headquarters', FRANK)),
  'stone.tower1Seconds': duration((base) => stoneSeconds(base, buildingHp(base, 'tower_00'))),
  'stone.tower2Seconds': duration((base) => stoneSeconds(base, buildingHp(base, 'tower_01'))),
  'stone.hqSeconds': duration((base) => stoneSeconds(base, buildingHp(base, 'headquarters'))),
  'stone.frankHqSeconds': duration((base) => stoneSeconds(base, buildingHp(base, 'headquarters', FRANK))),
  'hp.tower1': whole((base) => buildingHp(base, 'tower_00')),
  'hp.tower2': whole((base) => buildingHp(base, 'tower_01')),
  'hp.hq': whole((base) => buildingHp(base, 'headquarters')),
  'hp.frankHq': whole((base) => buildingHp(base, 'headquarters', FRANK)),
  ...Object.fromEntries(
    CATAPULT_FOES.flatMap(([name, tribe, id]) => [
      [`vs.catapult.${name}`, hit(tribe, id, 'vehicle')],
      [`vs.catapult.${name}Hits`, killedBy((base) => hitOf(base, tribe, id, 'vehicle'), catapultHp)],
    ]),
  ),
  'vs.catapult.arrowHits': killedBy((base) => hitOf(base, VIKING, 'house_bow', 'vehicle'), catapultHp),
};
