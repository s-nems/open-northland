import { clamp01, lerp, smoothstep } from '../math.js';
import { WEATHER_SNAP_SECONDS } from '../weather/climate.js';
import type { LightGrade } from './types.js';

/**
 * The darkness: the whole world's light falls toward a night, an Open Northland look tuned by eye. A
 * siege attack brings a full one and a map's rules any level. It darkens the script's grade toward
 * {@link FULL_DARKNESS_GRADE} and never brightens it, so a map already as dark keeps its own darkness;
 * the ground's local tints stay as they are. A level runs from 0, none, to 1, a full night.
 */

/** The script grade a full darkness reaches, as dark as the North Guard night. */
export const FULL_DARKNESS_GRADE: LightGrade = [0.56, 0.56, 0.56];
/** Game seconds a change of darkness takes. */
export const DARKNESS_FADE_SECONDS = 3;

/** A darkness on its way from one level to another, eased so each change starts and ends softly. */
export interface DarknessFade {
  from: number;
  to: number;
  /** The share of {@link DARKNESS_FADE_SECONDS} gone, 0 to 1. */
  progress: number;
}

/** A darkness resting at `level`. */
export function restingDarkness(level = 0): DarknessFade {
  return { from: level, to: level, progress: 1 };
}

/** Rest `fade` at `level` at once: the state a world was loaded in. */
export function settleDarkness(fade: DarknessFade, level: number): void {
  fade.from = level;
  fade.to = level;
  fade.progress = 1;
}

/** The level `fade` shows now. */
function shownDarkness(fade: DarknessFade): number {
  return lerp(fade.from, fade.to, smoothstep(0, 1, fade.progress));
}

/**
 * Moves `fade` on by `dt` game seconds toward `target` and answers the level it shows. A new target
 * fades from the level shown. A pause (`dt` 0) holds it; a step back or longer than
 * {@link WEATHER_SNAP_SECONDS} snaps, like the scene grade.
 */
export function fadeDarkness(fade: DarknessFade, target: number, dt: number): number {
  if (dt < 0 || dt > WEATHER_SNAP_SECONDS) {
    settleDarkness(fade, target);
    return target;
  }
  if (target !== fade.to) {
    fade.from = shownDarkness(fade);
    fade.to = target;
    fade.progress = 0;
  }
  fade.progress = clamp01(fade.progress + dt / DARKNESS_FADE_SECONDS);
  return shownDarkness(fade);
}

/** `script` darkened `level` of the way toward a full night, written into `out`: a share of the way to
 *  the night's grade, as a script tint between the two would be. A channel already darker than that keeps
 *  its own value. */
export function darkenGrade(
  script: LightGrade,
  level: number,
  out: [number, number, number],
): [number, number, number] {
  for (let c = 0; c < 3; c++) {
    const own = script[c] ?? 1;
    out[c] = Math.min(own, lerp(own, FULL_DARKNESS_GRADE[c] ?? 1, level));
  }
  return out;
}
