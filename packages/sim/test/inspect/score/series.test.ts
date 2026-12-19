import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  appendHistorySamples,
  HISTORY_SAMPLE_TICKS,
  type PlayerSample,
  soldierKitKey,
  zeroHistoryTotals,
} from '../../../src/components/index.js';
import { World } from '../../../src/ecs/world.js';
import { playerHistory, playerScore, scoreSeries } from '../../../src/index.js';
import {
  ADULT_POINTS,
  CHILD_POINTS,
  ECONOMY_UNIT_POINTS,
  ECONOMY_WINDOW_SAMPLES,
  TECHNOLOGY_POINTS,
  UNARMED_KIT_POINTS,
} from '../../../src/inspect/score/tuning.js';
import { combatContent } from '../../fixtures/content/combat.js';
import { economyContent } from '../../fixtures/content/economy.js';
import { TEST_MANIFEST } from '../../fixtures/content/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { societyContent } from '../../fixtures/content/societies.js';

const PLAYER = 1;
/** A good no recipe makes, so a unit is one point. */
const RAW_GOOD = 5;
const PRODUCED_PER_MINUTE = 10;
const MINUTES = ECONOMY_WINDOW_SAMPLES + 3;
/** The fixture's sawmill, standing at {@link SAWMILL_HITPOINTS}: four points. */
const SAWMILL = 2;
const SAWMILL_HITPOINTS = 4000;
const SAWMILL_POINTS = 4;
const SOLDIER = 31;

/** The fixture with a fist for its soldier and hit points for its sawmill. */
function scoredContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      ...economyContent,
      ...combatContent,
      ...societyContent,
      buildings: economyContent.buildings.map((building) =>
        building.typeId === SAWMILL ? { ...building, hitpoints: SAWMILL_HITPOINTS } : building,
      ),
      weapons: [
        ...combatContent.weapons,
        { typeId: 20, id: 'fist', tribeType: 1, jobType: SOLDIER, maxRange: 1, damage: { '0': 20 } },
      ],
    }),
  );
}

function sample(minute: number): PlayerSample {
  const totals = zeroHistoryTotals();
  totals.adults = 3;
  totals.children = 2;
  totals.technologies = 1;
  const unarmed = soldierKitKey(undefined, undefined);
  return {
    totals,
    stock: new Map(),
    worn: new Map(),
    produced: new Map([[RAW_GOOD, PRODUCED_PER_MINUTE * minute]]),
    consumed: new Map(),
    soldiersKilled: new Map([[unarmed, 1]]),
    buildingsRazed: new Map([[SAWMILL, 1]]),
    buildingTypes: new Map([[SAWMILL, { standing: 2, staffed: 1, posts: 2 }]]),
    soldierKits: new Map([[unarmed, { soldiers: 2, experience: 0 }]]),
  };
}

function sampledWorld(): World {
  const world = new World();
  for (let minute = 1; minute <= MINUTES; minute++) {
    appendHistorySamples(world, minute * HISTORY_SAMPLE_TICKS, new Map([[PLAYER, sample(minute)]]));
  }
  return world;
}

describe('match score', () => {
  it('scores the fighters, the dead and razed, the recent production and the settlement', () => {
    const content = scoredContent();
    const scores = scoreSeries(content, playerHistory(sampledWorld(), PLAYER));
    const last = scores.at(-1);
    // Two fresh bare fighters and one killed; one razed sawmill.
    expect(last?.military).toBe(3 * UNARMED_KIT_POINTS + SAWMILL_POINTS);
    // Ten minutes of production, however long the game ran.
    expect(last?.economy).toBe(ECONOMY_WINDOW_SAMPLES * PRODUCED_PER_MINUTE * ECONOMY_UNIT_POINTS);
    // Before ten minutes passed it counts from the game's start.
    expect(scores[2]?.economy).toBe(3 * PRODUCED_PER_MINUTE * ECONOMY_UNIT_POINTS);
    // Two sawmills, half their posts staffed, stand as one.
    expect(last?.settlement).toBe(3 * ADULT_POINTS + 2 * CHILD_POINTS + TECHNOLOGY_POINTS + SAWMILL_POINTS);
    expect(last?.total).toBe((last?.military ?? 0) + (last?.economy ?? 0) + (last?.settlement ?? 0));
  });

  it('reads a window further back for a tick range, so its first samples score as the whole history', () => {
    const content = scoredContent();
    const world = sampledWorld();
    const whole = scoreSeries(content, playerHistory(world, PLAYER));
    const from = (MINUTES - 1) * HISTORY_SAMPLE_TICKS;
    expect(playerScore(world, content, PLAYER, from)).toEqual(whole.slice(-2));
  });

  it('scores a range of a long game by the window before it, never as if the game began there', () => {
    const content = scoredContent();
    const world = new World();
    // Long enough that the old samples lie farther apart than the economy window.
    const minutes = 40 * 60;
    for (let minute = 1; minute <= minutes; minute++) {
      appendHistorySamples(world, minute * HISTORY_SAMPLE_TICKS, new Map([[PLAYER, sample(minute)]]));
    }
    const steady = ECONOMY_WINDOW_SAMPLES * PRODUCED_PER_MINUTE * ECONOMY_UNIT_POINTS;

    const whole = scoreSeries(content, playerHistory(world, PLAYER));
    expect(whole.slice(ECONOMY_WINDOW_SAMPLES).every((score) => score.economy === steady)).toBe(true);
    // A range that starts among the merged samples, and one whose view holds no sample before it.
    const merged = 10 * 60 * HISTORY_SAMPLE_TICKS;
    expect(playerScore(world, content, PLAYER, merged)[0]?.economy).toBe(steady);
    const unreached = scoreSeries(content, playerHistory(world, PLAYER, merged));
    expect(unreached[0]?.economy).toBe(0);
    expect(unreached.every((score) => score.economy <= steady)).toBe(true);
  });
});
