import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_SOLDIER_SWORD } from '@open-northland/content/catalog/jobs';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { components, type Entity, fx, type Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { ARMED, keptWeapon, spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import type { KnowledgeWeapon } from '@open-northland/world-view/knowledge/model';
import { describe, expect, it } from 'vitest';
import {
  FRANK,
  FRANK_SMITHY_HITPOINTS,
  HOUSE,
  knowledgeContent,
  SMITHY_HITPOINTS,
  VIKING,
} from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';
import {
  blowResult,
  breakdown,
  type CalculatorState,
  type DuelFighter,
  duelResult,
  initialCalculator,
  ranking,
  resolveTarget,
} from '../../../src/hud/knowledge/calculator.js';
import {
  ANIMAL_TARGET,
  type BlowModifiers,
  combatTargets,
  HIT_DIRECTION,
  HUMAN_HITPOINTS,
  landed,
} from '../../../src/hud/knowledge/combat.js';
import { createSceneSim } from '../../../src/scenes/runtime.js';
import { goodBySlug } from '../../../src/scenes/sandbox-queries.js';

const SPEAR_TYPE = 2;
const BOW_TYPE = 6;
const CATAPULT_TYPE = 7;
const CLIP_TICKS = 24;
const MAP_CELLS = 16;

const content = knowledgeContent();
const base = createKnowledgeBase(content);
const targets = combatTargets(base);

const row = (over: Partial<KnowledgeWeapon> = {}): KnowledgeWeapon => ({
  typeId: 1,
  id: 'iron_spear',
  jobType: 33,
  jobName: null,
  goodType: 40,
  goodName: null,
  mainType: SPEAR_TYPE,
  weight: 0,
  minRange: 1,
  maxRange: 1,
  damage: { '0': 1000, '2': 800, '3': 4, '6': 40, '7': 30 },
  clipTicks: CLIP_TICKS,
  blows: 1,
  usable: true,
  arrowBlockPct: null,
  ...over,
});

/** A base whose viking arsenal is exactly `rows`. */
const armedBase = (rows: readonly KnowledgeWeapon[]) => ({
  ...base,
  weapons: new Map([[VIKING, rows]]),
});

const fighter = (over: Partial<DuelFighter>): DuelFighter => ({
  tribe: VIKING,
  weapon: 'iron_spear',
  points: 0,
  strength: false,
  armour: 'bare',
  defense: false,
  ...over,
});

describe('breakdown', () => {
  const modifiers: readonly BlowModifiers[] = [
    { direction: HIT_DIRECTION.front, points: 0, strength: false, defense: false, targetPoints: 0 },
    { direction: HIT_DIRECTION.behind, points: 60, strength: true, defense: true, targetPoints: 100 },
    { direction: HIT_DIRECTION.backSide, points: 100, strength: true, defense: false, targetPoints: 30 },
  ];
  const weapons = [
    row(),
    row({ id: 'hero_spear' }),
    row({ id: 'long_bow', mainType: BOW_TYPE }),
    row({ id: 'catapult', mainType: CATAPULT_TYPE }),
    row({ damage: { '2': 3 } }),
  ];

  it('sums to what landed() answers for every weapon, target and modifier mix', () => {
    for (const weapon of weapons) {
      for (const target of [...targets, ANIMAL_TARGET]) {
        for (const blow of modifiers) {
          const rows = breakdown(weapon, target, blow);
          expect(rows.reduce((sum, r) => sum + r.change, 0)).toBe(landed(weapon, target, blow));
        }
      }
    }
  });
});

describe('resolveTarget', () => {
  const start = initialCalculator(base, VIKING).target;

  it("reads a house's durability for the tribe that owns it", () => {
    const house = base.buildingByType.get(HOUSE.smithy)?.id ?? '';
    const of = (buildingTribe: number) =>
      resolveTarget(base, { ...start, kind: 'building', building: house, buildingTribe })?.fullHealth;
    expect(of(VIKING)).toBe(SMITHY_HITPOINTS);
    expect(of(FRANK)).toBe(FRANK_SMITHY_HITPOINTS);
  });
});

describe('blowResult', () => {
  const armed = armedBase([row({ blows: 2 })]);
  const state = (over: Partial<CalculatorState['target']>): CalculatorState => {
    const start = initialCalculator(armed, VIKING);
    return { ...start, target: { ...start.target, armour: 'bare', ...over } };
  };

  it('counts whole clips for the time and every blow of a clip for the rate', () => {
    const result = blowResult(armed, state({}));
    const damage = 1000;
    expect(result?.damage).toBe(damage);
    expect(result?.hits).toBe(HUMAN_HITPOINTS / damage);
    // 5 blows at 2 a clip finish in the third clip.
    expect(result?.seconds).toBeCloseTo(3 * CLIP_TICKS * (1 / 12), 5);
    expect(result?.perSecond).toBeCloseTo((damage * 2) / (CLIP_TICKS / 12), 5);
  });
});

describe('ranking', () => {
  it('sorts by time to kill, the blow that cannot kill last at no bar', () => {
    const fast = row({ id: 'iron_spear' });
    const slow = row({ id: 'wooden_spear', clipTicks: CLIP_TICKS * 2 });
    const useless = row({ id: 'long_sword', damage: {} });
    const armed = armedBase([useless, slow, fast]);
    const start = initialCalculator(armed, VIKING);
    const rows = ranking(armed, { ...start, target: { ...start.target, armour: 'bare' } });
    expect(rows.map((r) => r.weapon.id)).toEqual(['iron_spear', 'wooden_spear', 'long_sword']);
    expect(rows.map((r) => r.share)).toEqual([1, 0.5, 0]);
  });
});

describe('duelResult', () => {
  const armed = armedBase([
    row({ id: 'iron_spear' }),
    row({ id: 'wooden_spear', damage: { '0': 500 } }),
    row({ id: 'long_sword', damage: {} }),
    row({ id: 'short_sword', damage: { '0': 2500 }, clipTicks: CLIP_TICKS * 2, blows: 2 }),
  ]);

  it('gives the win to the faster kill, with the health the loser left it', () => {
    const result = duelResult(armed, [fighter({}), fighter({ weapon: 'wooden_spear' })]);
    // 5 blows against 10: the loser lands 5 clips of 500 before falling.
    expect(result?.verdict).toEqual({
      kind: 'win',
      winner: 0,
      seconds: (5 * CLIP_TICKS) / 12,
      healthLeft: HUMAN_HITPOINTS - 5 * 500,
    });
  });
});

describe('the calculator against the sim', () => {
  const FIGHT_HP = 100_000;
  const STRIKER_POINTS = 60;
  const TARGET_POINTS = 30;
  const CHAMPION = { x: 8, y: 6 } as const;
  const RIVAL = { x: 10, y: 6 } as const;
  const RED = 1;
  const RUN_TICKS = 200;
  const { Equipment, Health, MISC_EQUIP_SLOTS, SettlerProgress } = components;

  /** A short-sword soldier carrying `amulets`, at `points` of fight experience that blows will not move. */
  function duelist(
    sim: Simulation,
    at: { readonly x: number; readonly y: number },
    owner: number,
    amulets: readonly string[],
    points: number,
  ): Entity {
    const e = spawnSettlerDirect(sim, ARMED.shortSword, at.x, at.y, owner);
    const misc = Array.from({ length: MISC_EQUIP_SLOTS }, (_, slot) => {
      const slug = amulets[slot];
      return slug === undefined ? null : { goodType: goodBySlug(sim, slug), degreeOfUse: fx.fromInt(0) };
    });
    sim.world.add(e, Equipment, { boots: null, tool: null, weapon: keptWeapon(sim, e), armor: null, misc });
    sim.world.add(e, Health, { hitpoints: FIGHT_HP, max: FIGHT_HP });
    sim.world
      .mut(e, SettlerProgress)
      .experience.set(systems.FIGHT_EXPERIENCE_TYPE.PERSONAL, systems.fightUnitsOfPoints(points));
    components.stampMissionBehaviour(sim.world, e, MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE);
    return e;
  }

  it('lands the blow the sim lands, with experience on both sides and both amulets', () => {
    let champion: Entity | undefined;
    let rival: Entity | undefined;
    const sim = createSceneSim({
      seed: 3,
      terrain: grassTerrain(MAP_CELLS, MAP_CELLS),
      build: (s) => {
        champion = duelist(s, CHAMPION, HUMAN_PLAYER, ['amulet_strength'], STRIKER_POINTS);
        rival = duelist(s, RIVAL, RED, ['amulet_defense'], TARGET_POINTS);
        s.enqueueSetup({ kind: 'attackUnit', entity: champion, target: rival });
      },
    });
    let dealt: number | undefined;
    for (let i = 0; i < RUN_TICKS && dealt === undefined; i++) {
      sim.step();
      for (const ev of sim.events.current())
        if (ev.kind === 'combatHit' && ev.attacker === champion && ev.target === rival) dealt = ev.damage;
    }
    const knowledge = createKnowledgeBase(sim.content);
    const weapon = knowledge.weapons.get(PRIMARY_TRIBE)?.find((w) => w.jobType === JOB_SOLDIER_SWORD);
    const bare = combatTargets(knowledge).find((t) => t.id === 'bare');
    if (weapon === undefined || bare === undefined) throw new Error('setup: sword row and bare target');
    const calculated = landed(weapon, bare, {
      direction: HIT_DIRECTION.front,
      points: STRIKER_POINTS,
      strength: true,
      defense: true,
      targetPoints: TARGET_POINTS,
    });
    expect(calculated).not.toBe(landed(weapon, bare));
    expect(dealt).toBe(calculated);
  });
});
