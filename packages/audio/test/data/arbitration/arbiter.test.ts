import { describe, expect, it } from 'vitest';
import {
  NO_REPEAT_FREE_CHOICES,
  noRepeatDepth,
  POOL_INSTANCE_CAP,
  POOL_RETRIGGER_S,
  WORLD_VOICE_CAP,
} from '../../../src/data/arbitration/one-shot-ledger.js';
import { JINGLE_BIRTH, JINGLE_DEATH, JINGLE_DUCK_HOLD_MS } from '../../../src/data/bank/bindings.js';
import { type OneShot, OneShotArbiter, SCREAM_BURST, SFX_BURST } from '../../../src/index.js';
import { battleEvents, battleShots, battleSnapshot } from '../../support/battle.js';

/**
 * The arbiter rations a frame's one-shots by lane: jingles one at a time with a cooldown that grows
 * while a type keeps firing, voices and SFX from a rate budget loudest first, and everything without a
 * lane untouched. Time is the audio clock, passed in. Voice and SFX shots come from the director's
 * fixture battle, so the tests meet the shapes play produces.
 */

function jingle(musicType: number, key: string): OneShot {
  const duckMusicMs = JINGLE_DUCK_HOLD_MS.get(musicType);
  return {
    files: [`jingles/${musicType}.wav`],
    gain: 0.9,
    pan: 0,
    key,
    lane: { kind: 'jingle', musicType },
    ...(duckMusicMs === undefined ? {} : { duckMusicMs }),
  };
}

function lane(shots: readonly OneShot[], kind: 'voice' | 'sfx'): OneShot[] {
  return shots.filter((s) => s.lane?.kind === kind);
}

const BIRTH_S = (JINGLE_DUCK_HOLD_MS.get(JINGLE_BIRTH) ?? 0) / 1000;

describe('jingle lane', () => {
  it('swallows a repeat of a type still ringing and rings it again once its cooldown has passed', () => {
    const arbiter = new OneShotArbiter();
    expect(arbiter.decide([jingle(JINGLE_BIRTH, 'born:1')], 0)).toHaveLength(1);
    expect(arbiter.decide([jingle(JINGLE_BIRTH, 'born:2')], 1)).toHaveLength(0);
    expect(arbiter.decide([], 2)).toHaveLength(0); // a swallowed repeat never rings late
    expect(arbiter.decide([jingle(JINGLE_BIRTH, 'born:3')], BIRTH_S + 0.1)).toHaveLength(1);
  });

  it('rings a death over a birth still sounding, and a birth waits for a death to end', () => {
    const arbiter = new OneShotArbiter();
    expect(arbiter.decide([jingle(JINGLE_BIRTH, 'born:1')], 0)).toHaveLength(1);
    const over = arbiter.decide([jingle(JINGLE_DEATH, 'died:1')], 1);
    expect(over.map((s) => s.key)).toEqual(['died:1']);
    // A fresh birth arrives while the death rings: it waits, then rings when the lane frees.
    expect(arbiter.decide([jingle(JINGLE_BIRTH, 'born:2')], BIRTH_S + 0.2)).toHaveLength(0);
    const deathEnd = 1 + (JINGLE_DUCK_HOLD_MS.get(JINGLE_DEATH) ?? 0) / 1000;
    expect(arbiter.decide([], deathEnd - 0.1)).toHaveLength(0);
    expect(arbiter.decide([], deathEnd + 0.1).map((s) => s.key)).toEqual(['born:2']);
  });
});

describe('sfx and voice lanes', () => {
  const snapshot = battleSnapshot(40);
  const battle = battleShots(snapshot, battleEvents(40));
  it('starts the loudest shot of each pool, and rations voices separately from sfx', () => {
    const started = new OneShotArbiter().decide(battle, 0);
    for (const kind of ['voice', 'sfx'] as const) {
      const pools = new Set(lane(battle, kind).map((s) => s.files));
      expect(lane(started, kind)).toHaveLength(
        Math.min(pools.size, kind === 'voice' ? SCREAM_BURST : SFX_BURST),
      );
      for (const shot of lane(started, kind)) {
        const pool = lane(battle, kind).find((s) => s.key === shot.key)?.files;
        const rivals = lane(battle, kind).filter((s) => s.files === pool);
        const offered = rivals.find((s) => s.key === shot.key);
        expect(offered?.gain).toBe(Math.max(...rivals.map((s) => s.gain)));
      }
    }
  });

  it('never rations an order answer: it has no lane and always plays', () => {
    const shots = battleShots(snapshot, battleEvents(40), { responses: [{ members: [2] }] });
    const answers = shots.filter((s) => s.key.startsWith('respond:'));
    expect(answers).toHaveLength(1);
    expect(answers[0]?.lane).toBeUndefined();
    expect(new OneShotArbiter().decide(shots, 0).map((s) => s.key)).toContain(answers[0]?.key);
  });
});

/** A synthetic pool: shots of one group share the array, as the director's do. */
function wavPool(name: string, size: number): readonly string[] {
  return Array.from({ length: size }, (_, i) => `${name}${i + 1}.wav`);
}

function worldShot(
  files: readonly string[],
  key: string,
  gain: number,
  kind: 'voice' | 'sfx' = 'sfx',
): OneShot {
  return { files, gain, pan: 0, key, lane: { kind } };
}

/** A [0,1) source cycling through `values`, so a test can steer the picks. */
function cycling(values: readonly number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] ?? 0;
}

describe('wav picks', () => {
  it('hands the engine one wav and never repeats the pool`s last ones', () => {
    for (const size of [1, 2, 3, 10]) {
      const files = wavPool(`p${size}-`, size);
      const arbiter = new OneShotArbiter({ random: cycling([0, 0.99, 0.5, 0.25, 0.75]) });
      const picks: string[] = [];
      for (let i = 0; i < 40; i++) {
        const [started] = arbiter.decide([{ files, gain: 1, pan: 0, key: `answer:${i}` }], i * 10);
        expect(started?.files).toHaveLength(1);
        picks.push(started?.files[0] ?? '');
      }
      const depth = noRepeatDepth(size);
      expect(depth).toBe(size === 1 ? 0 : size === 2 ? 1 : size - NO_REPEAT_FREE_CHOICES);
      for (let i = 0; i + depth < picks.length; i++) {
        expect(new Set(picks.slice(i, i + depth + 1)).size).toBe(depth + 1);
      }
      expect(new Set(picks).size).toBe(size);
    }
  });
});

/** The [0,1) draw that jitters nothing: the middle of the range. */
const UNJITTERED = 0.5;
describe('instance caps', () => {
  it(`holds a pool to ${POOL_INSTANCE_CAP} at once and its starts ${POOL_RETRIGGER_S} s apart`, () => {
    const files = wavPool('swing', 10);
    const arbiter = new OneShotArbiter({ playback: { clipLengthS: () => 100 } });
    const starts: number[] = [];
    for (let t = 0; t < 5; t += 0.01) {
      const frame = Array.from({ length: 5 }, (_, i) => worldShot(files, `swing:${t}:${i}`, 1));
      if (arbiter.decide(frame, t).length > 0) starts.push(t);
    }
    expect(starts).toHaveLength(POOL_INSTANCE_CAP);
    for (let i = 1; i < starts.length; i++) {
      expect((starts[i] ?? 0) - (starts[i - 1] ?? 0)).toBeGreaterThanOrEqual(POOL_RETRIGGER_S - 1e-9);
    }
  });

  it('drops a world shot quieter than all that play once the world is full, and steals the quietest for a louder one', () => {
    const stopped: number[] = [];
    // A source at the middle of its range leaves every level unjittered, so the gains compare exactly.
    const arbiter = new OneShotArbiter({
      random: () => UNJITTERED,
      playback: { clipLengthS: () => 1000, stop: (i) => stopped.push(i) },
    });
    const started: OneShot[] = [];
    const firstPool = wavPool('fill0-', 1);
    let t = 0;
    for (let n = 0; started.length < WORLD_VOICE_CAP; n++, t += 1) {
      const files = n === 0 ? firstPool : wavPool(`fill${n}-`, 1);
      started.push(...arbiter.decide([worldShot(files, `fill:${n}`, n === 0 ? 0.3 : 0.5)], t));
    }
    const quietest = started[0]?.instance;
    expect(quietest).toBeDefined();
    expect(arbiter.decide([worldShot(wavPool('soft', 1), 'soft', 0.2)], t)).toHaveLength(0);
    expect(arbiter.decide([worldShot(wavPool('even', 1), 'even', 0.3)], t + 1)).toHaveLength(0);
    const loud = arbiter.decide([worldShot(wavPool('loud', 1), 'loud', 0.9)], t + 2);
    expect(loud.map((s) => s.key)).toEqual(['loud']);
    expect(stopped).toEqual([quietest]);
    // The stolen voice left its pool and its wav: the pool starts again over the next quietest.
    const back = arbiter.decide([{ ...worldShot(firstPool, 'fill:again', 0.9), exclusive: 'wav' }], t + 2.5);
    expect(back.map((s) => s.key)).toEqual(['fill:again']);
    expect(stopped).toHaveLength(2);
    // Answers and jingles are neither counted nor stolen: they start in a full world and stop nothing.
    const answer: OneShot = {
      files: wavPool('ok', 2),
      gain: 0.1,
      pan: 0,
      key: 'respond:x',
      exclusive: 'group',
    };
    const out = arbiter.decide([answer, jingle(JINGLE_DEATH, 'died:1')], t + 3);
    expect(out.map((s) => s.key).sort()).toEqual(['died:1', 'respond:x']);
    expect(stopped).toHaveLength(2);
  });
});
