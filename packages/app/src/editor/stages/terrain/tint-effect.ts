import { NO_TINT } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { tintMultipliers } from '../../layers/tints.js';

/** How far a tint's mean multiplier strays from neutral before it counts as darker or brighter, and how
 *  far its channels stray from each other before it has a hue. Editor design values. */
const LIGHT_STEP = 0.04;
const HUE_STEP = 0.06;
const FULL_TURN = 360;
const HUE_SIXTH = 60;

type TintWords = EditorMessages['terrain']['tint'];
type TintGroup = keyof TintWords['groups'];
type TintLight = keyof TintWords['light'];
type TintHue = keyof TintWords['hues'];

/** The hues by the start of their arc, in degrees: red wraps round. Editor design values. */
const HUE_ARCS: readonly (readonly [from: number, hue: TintHue])[] = [
  [15, 'orange'],
  [45, 'yellow'],
  [70, 'green'],
  [170, 'cyan'],
  [200, 'blue'],
  [260, 'purple'],
  [300, 'pink'],
  [345, 'red'],
];
const WARM: ReadonlySet<TintHue> = new Set(['red', 'orange', 'yellow']);
const COOL: ReadonlySet<TintHue> = new Set(['cyan', 'blue', 'purple']);
/** The palette's groups, in its order. */
export const TINT_GROUPS: readonly TintGroup[] = ['darker', 'brighter', 'warmer', 'cooler', 'other'];
/** The lightnesses in the order a group lists them, so darker and brighter swatches never alternate. */
const TINT_LIGHTS: readonly TintLight[] = ['same', 'darker', 'brighter'];

/** What a table colour does to the ground it multiplies: its group, its lightness and hue, and the
 *  mean of its multipliers and its hue angle, which order it in the group. */
export interface TintEffect {
  readonly group: TintGroup;
  readonly light: TintLight;
  readonly hue: TintHue | null;
  readonly mean: number;
  readonly angle: number;
}

export function tintEffect(colour: number): TintEffect {
  const [r, g, b] = tintMultipliers(colour).map((multiplier) => multiplier - 1) as [number, number, number];
  const mean = (r + g + b) / 3;
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  const light: TintLight = mean < -LIGHT_STEP ? 'darker' : mean > LIGHT_STEP ? 'brighter' : 'same';
  const spread = most - least;
  let angle = 0;
  if (spread > 0) {
    const sixth = most === r ? (g - b) / spread : most === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
    angle = (sixth * HUE_SIXTH + FULL_TURN) % FULL_TURN;
  }
  const hue =
    spread < HUE_STEP ? null : ([...HUE_ARCS].reverse().find(([from]) => angle >= from)?.[1] ?? 'red');
  const group: TintGroup =
    hue === null
      ? light === 'same'
        ? 'other'
        : light
      : WARM.has(hue)
        ? 'warmer'
        : COOL.has(hue)
          ? 'cooler'
          : 'other';
  return { group, light, hue, mean, angle };
}

/** What a tint does, in words: its lightness, and its hue where it has one. */
function tintEffectText(words: TintWords, { light, hue }: TintEffect): string {
  return hue === null
    ? words.light[light]
    : formatMessage(words.effect, { light: words.light[light], hue: words.hues[hue] });
}

/** A tint as the palette names it: what table colour `colour` does, and its entry `entry`. */
export function tintName(words: TintWords, colour: number, entry: number): string {
  return formatMessage(words.swatch, { effect: tintEffectText(words, tintEffect(colour)), entry });
}

/**
 * The entries the palette offers: one per colour of entries 1 to 255 other
 * than the neutral colour of entry 0, each the lowest entry of its colour, by their group and, in a
 * group, the equally light first, then the darker, then the brighter, each from the mildest to the
 * strongest and round the hues.
 */
export function tintSwatches(
  palette: readonly number[],
): readonly { readonly entry: number; readonly effect: TintEffect }[] {
  const neutral = palette[NO_TINT];
  const seen = new Set<number | undefined>([neutral]);
  const swatches: { entry: number; effect: TintEffect }[] = [];
  for (let entry = NO_TINT + 1; entry < palette.length; entry++) {
    const colour = palette[entry];
    if (colour === undefined || seen.has(colour)) continue;
    seen.add(colour);
    swatches.push({ entry, effect: tintEffect(colour) });
  }
  return swatches.sort(
    (a, b) =>
      TINT_GROUPS.indexOf(a.effect.group) - TINT_GROUPS.indexOf(b.effect.group) ||
      TINT_LIGHTS.indexOf(a.effect.light) - TINT_LIGHTS.indexOf(b.effect.light) ||
      Math.abs(a.effect.mean) - Math.abs(b.effect.mean) ||
      a.effect.angle - b.effect.angle,
  );
}

/** The swatch that stands for the colour of `entry`: the lowest entry of that colour, or `NO_TINT`
 *  for the neutral one. */
export function swatchEntryOf(palette: readonly number[], entry: number): number {
  const colour = palette[entry];
  if (colour === undefined || colour === palette[NO_TINT]) return NO_TINT;
  return palette.indexOf(colour);
}
