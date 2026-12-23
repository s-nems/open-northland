import type { Entity, SimEvent, WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  ATTACK_HOLD_TICKS,
  CALM_MOOD,
  MUSIC_VARIANTS,
  type MusicMoodState,
  musicIntensity,
  nextMusicMood,
  ownCalmStem,
  ownTenseStem,
  TENSE_ENTER_THREAT,
  TENSE_EXIT_THREAT,
  THREAT_HALF_LIFE_TICKS,
  WEALTHY_POPULATION,
} from '../../../src/index.js';

/**
 * The music's mood: a run of blows between us and another player latches a battle that turns tense
 * fast and calms slowly, the attack hold sustains a battle but never starts one, and the head-count
 * moves a mission in and out of Wealthy. Every latch is hysteretic, so a figure sitting on a line
 * cannot flip the music.
 */

const MISSION_ARABS1 = MUSIC_VARIANTS.missionArabs1;
const US = 1;
const THEM = 2;
const OUR_SETTLER = 10;
const THEIR_SETTLER = 20;
const DEER = 30;
const START_TICK = 100;
const entity = (id: number): Entity => id as Entity;

/** Two combatants, one ours and one theirs, and an unowned deer, at whatever tick the case needs. */
function snapshotAt(tick: number): WorldSnapshot {
  return {
    tick,
    entities: [
      { id: OUR_SETTLER, components: { Owner: { player: US } } },
      { id: THEIR_SETTLER, components: { Owner: { player: THEM } } },
      { id: DEER, components: {} },
    ],
    events: [],
  };
}

/** A melee blow on `target`, struck by `attackerPlayer`'s side. */
const hitOn = (target: number, attackerPlayer = THEM): SimEvent => ({
  kind: 'combatHit',
  damage: 250,
  targetMaxHealth: 1000,
  attacker: entity(99),
  attackerPlayer,
  target: entity(target),
  at: { hx: 0, hy: 0 },
});

/** A wolf's bite on `target`: a blow from nobody's side. */
const biteOn = (target: number): SimEvent => ({
  kind: 'combatHit',
  damage: 250,
  targetMaxHealth: 1000,
  attacker: entity(98),
  target: entity(target),
  at: { hx: 0, hy: 0 },
});

const blows = (count: number, blow: () => SimEvent = () => hitOn(OUR_SETTLER)): SimEvent[] =>
  Array.from({ length: count }, blow);

const moodAfter = (
  previous: MusicMoodState,
  events: readonly SimEvent[],
  population = 0,
  tick = START_TICK,
) =>
  nextMusicMood(previous, {
    events,
    snapshot: snapshotAt(tick),
    standing: { population, stance: 'neutral' },
    localPlayer: US,
  });

describe('music intensity', () => {
  it('stays calm on a wolf’s bites, however many', () => {
    const MANY = 10;
    const mood = moodAfter(
      CALM_MOOD,
      blows(MANY, () => biteOn(OUR_SETTLER)),
    );
    expect(mood.battle).toBe(false);
    expect(mood.threat).toBe(0);
    expect(musicIntensity(mood)).toBe('calm');
  });

  it('stays calm on a lone blow from another player, which only starts the attack hold', () => {
    const mood = moodAfter(CALM_MOOD, [hitOn(OUR_SETTLER)]);
    expect(mood.attackUntilTick).toBe(START_TICK + ATTACK_HOLD_TICKS);
    expect(musicIntensity(mood)).toBe('calm');
  });

  it('latches a battle on a run of blows from another player', () => {
    expect(musicIntensity(moodAfter(CALM_MOOD, blows(TENSE_ENTER_THREAT - 1)))).toBe('calm');
    expect(musicIntensity(moodAfter(CALM_MOOD, blows(TENSE_ENTER_THREAT)))).toBe('tense');
  });

  it('sustains a battle through the attack hold after its threat decays', () => {
    const battle = moodAfter(CALM_MOOD, blows(TENSE_ENTER_THREAT));
    // A late blow restarts the hold; long after it the threat sits under the exit line.
    const lateTick = START_TICK + THREAT_HALF_LIFE_TICKS * 4;
    const late = moodAfter(battle, [hitOn(OUR_SETTLER)], 0, lateTick);
    const quietTick = lateTick + ATTACK_HOLD_TICKS - 1;
    const held = moodAfter(late, [], 0, quietTick);
    expect(held.threat).toBeLessThan(TENSE_EXIT_THREAT);
    expect(musicIntensity(held)).toBe('tense');
    expect(musicIntensity(moodAfter(held, [], 0, lateTick + ATTACK_HOLD_TICKS))).toBe('calm');
  });

  it('calms a battle once its threat decays below the exit line and the hold has run out', () => {
    const battle = moodAfter(CALM_MOOD, blows(TENSE_ENTER_THREAT));
    const halvings = Math.ceil(Math.log2(TENSE_ENTER_THREAT / TENSE_EXIT_THREAT));
    const justAbove = moodAfter(battle, [], 0, START_TICK + (halvings - 1) * THREAT_HALF_LIFE_TICKS);
    expect(justAbove.battle).toBe(true);
    const calmed = moodAfter(justAbove, [], 0, START_TICK + halvings * THREAT_HALF_LIFE_TICKS);
    expect(musicIntensity(calmed)).toBe('calm');
  });

  it('ignores a fight between two other players and a raised alarm', () => {
    const THIRD = 3;
    expect(
      moodAfter(
        CALM_MOOD,
        blows(TENSE_ENTER_THREAT, () => hitOn(THEIR_SETTLER, THIRD)),
      ).threat,
    ).toBe(0);
    const ourAlarm: SimEvent = { kind: 'defenceAlarmRaised', entity: entity(OUR_SETTLER), player: US };
    expect(moodAfter(CALM_MOOD, [ourAlarm]).attackUntilTick).toBe(0);
  });
});

describe('wealth', () => {
  it('promotes a mission to Wealthy at the settled head-count', () => {
    expect(moodAfter(CALM_MOOD, [], WEALTHY_POPULATION - 1).wealthy).toBe(false);
    expect(moodAfter(CALM_MOOD, [], WEALTHY_POPULATION).wealthy).toBe(true);
  });
});

describe('own stems', () => {
  it('picks a mission’s calm stem by its wealth and fights to its Danger stem', () => {
    expect(ownCalmStem(MISSION_ARABS1, 'neutral', false)).toBe('mission_arabs1_standard');
    expect(ownCalmStem(MISSION_ARABS1, 'neutral', true)).toBe('mission_arabs1_wealthy');
    expect(ownTenseStem(MISSION_ARABS1)).toBe('mission_arabs1_danger');
  });
});
