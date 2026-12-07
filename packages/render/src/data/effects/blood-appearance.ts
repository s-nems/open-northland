import type { BloodColor } from '@open-northland/data';
import type { components } from '@open-northland/sim';

export type BloodPalette = 0 | 1 | 2 | 3;
export interface BloodAppearance {
  readonly palette: BloodPalette;
  readonly volume: number;
}

/** How a tribe's people mark the world: the blood they shed and whether their steps print the ground. */
export interface TribeMarks {
  readonly blood: BloodAppearance;
  readonly footprints: boolean;
}
/** The {@link TribeMarks} of a tribe the content gives any; undefined for a tribe that marks as a person. */
export type TribeMarkLookup = (tribe: number) => TribeMarks | undefined;

/** The palette each blood colour is drawn through, an index into {@link BLOOD_PALETTES}. */
const PALETTE_OF: Readonly<Record<BloodColor, BloodPalette>> = {
  red: 0,
  darkred: 1,
  slateblue: 2,
  burgundy: 3,
};
const PERCENT = 100;
const HUMAN_BLOOD: BloodAppearance = { palette: PALETTE_OF.red, volume: 1 };

/** The {@link TribeMarkLookup} of the content's tribes (`bloodColor`, `bloodVolume`, `noFootprintsFlag`). */
export function tribeMarkLookup(
  tribes: readonly {
    readonly typeId?: number | undefined;
    readonly bloodColor?: BloodColor | undefined;
    readonly bloodVolumePct?: number | undefined;
    readonly noFootprints?: boolean | undefined;
  }[],
): TribeMarkLookup {
  const marks = new Map<number, TribeMarks>();
  for (const { typeId, bloodColor, bloodVolumePct, noFootprints } of tribes) {
    if (typeId === undefined) continue;
    if (bloodColor === undefined && bloodVolumePct === undefined && noFootprints !== true) continue;
    marks.set(typeId, {
      blood: {
        palette: PALETTE_OF[bloodColor ?? 'red'],
        volume: (bloodVolumePct ?? PERCENT) / PERCENT,
      },
      footprints: noFootprints !== true,
    });
  }
  return (tribe) => marks.get(tribe);
}

export function bloodAppearance(
  identity: components.SettlerIdentity | undefined,
  marks: TribeMarkLookup | undefined,
): BloodAppearance {
  if (identity === undefined) return HUMAN_BLOOD;
  return marks?.(identity.tribe)?.blood ?? HUMAN_BLOOD;
}

/** Linear transforms shared by textures and procedural stains. Neutral adds an achromatic
 * fraction of the original red intensity, keeping the blue muted even along thin edges. */
export const BLOOD_PALETTES = [
  { swap: false, rgb: [1, 1, 1], neutral: 0 },
  { swap: false, rgb: [0.7, 0.8, 0.85], neutral: 0 },
  { swap: true, rgb: [0.55, 1.7, 0.34], neutral: 0.2 },
  { swap: false, rgb: [0.65, 0.8, 2.1], neutral: 0 },
] as const;
