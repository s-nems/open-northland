import { describe, expect, it } from 'vitest';
import {
  DARKNESS_FADE_SECONDS,
  darkenGrade,
  fadeDarkness,
  restingDarkness,
} from '../../../src/data/lighting/darkness.js';
import { gradeLuma, nightLevel } from '../../../src/data/lighting/grade.js';
import type { LightGrade } from '../../../src/data/lighting/types.js';

/** A render frame at 60 fps, in game seconds. */
const FRAME = 1 / 60;
const DAY: LightGrade = [1, 1, 1];
/** The grade a siege's attack night has darkened a day to. */
const ATTACK_NIGHT: LightGrade = [0.56, 0.56, 0.56];
const DUSK = 0.4;

/** The level shown after `seconds` of frames fading toward `target`. */
function fadeFor(from: number, target: number, seconds: number): number {
  const fade = restingDarkness(from);
  let shown = from;
  for (let t = 0; t < seconds; t += FRAME) shown = fadeDarkness(fade, target, FRAME);
  return shown;
}

describe('fadeDarkness', () => {
  it('falls to its level over the fade time, softly at both ends, and lifts as long', () => {
    const quarter = fadeFor(0, 1, DARKNESS_FADE_SECONDS / 4);
    const half = fadeFor(0, 1, DARKNESS_FADE_SECONDS / 2);
    expect(quarter).toBeLessThan(0.25);
    expect(half).toBeCloseTo(0.5, 1);
    expect(fadeFor(0, DUSK, DARKNESS_FADE_SECONDS + FRAME)).toBe(DUSK);
    expect(fadeFor(DUSK, 0, DARKNESS_FADE_SECONDS + FRAME)).toBe(0);
  });

  it('turns toward a new level from the one it shows, without a jump', () => {
    const fade = restingDarkness();
    let shown = 0;
    for (let t = 0; t < DARKNESS_FADE_SECONDS / 2; t += FRAME) shown = fadeDarkness(fade, 1, FRAME);
    const turned = fadeDarkness(fade, DUSK, FRAME);
    expect(Math.abs(turned - shown)).toBeLessThan(0.01);
  });

  it('holds while paused and snaps on a jump or a step back', () => {
    const fade = restingDarkness(DUSK);
    expect(fadeDarkness(fade, 1, 0)).toBe(DUSK);
    expect(fadeDarkness(fade, 1, 60)).toBe(1);
    expect(fadeDarkness(fade, 0, -1)).toBe(0);
  });
});

describe('darkenGrade', () => {
  const out: [number, number, number] = [1, 1, 1];
  const levels = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];

  it("at a full darkness turns a day into the siege's attack night, which lights the lamps", () => {
    expect(darkenGrade(DAY, 1, out)).toEqual([...ATTACK_NIGHT]);
    expect(nightLevel(out)).toBe(1);
    expect(darkenGrade(DAY, 0, out)).toEqual([...DAY]);
  });

  it('darkens more with every level and never brightens a channel, over a day, a sun or a tinted dusk', () => {
    const scripts: LightGrade[] = [DAY, [1.2, 1.1, 0.9], [0.8, 0.6, 0.5]];
    for (const script of scripts) {
      let last = Number.POSITIVE_INFINITY;
      for (const level of levels) {
        const grade = darkenGrade(script, level, out);
        for (let c = 0; c < grade.length; c++) expect(grade[c]).toBeLessThanOrEqual(script[c] ?? 1);
        expect(gradeLuma(grade)).toBeLessThanOrEqual(last);
        last = gradeLuma(grade);
      }
    }
  });

  it('keeps a darker script night as it is', () => {
    const deep: LightGrade = [0.3, 0.32, 0.45];
    expect(darkenGrade(deep, 1, out)).toEqual([0.3, 0.32, 0.45]);
  });
});
