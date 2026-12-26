import { type NightLights, NightOpening, VehicleLantern } from '@open-northland/data';
import { z } from 'zod';
import { NIGHT_LIGHTS_FILE } from '../../data-layout.js';
import { errorMessage } from '../../errors.js';
import { readSourceFile, resolveSourceFile, type SourceRoots } from '../../roots.js';

const NIGHT_LIGHTS_VERSION = 1;

/** The file's layout (`docs/DATA-PACK.md`, "Night lights"). */
const NightLightsDocument = z.strictObject({
  version: z.literal(NIGHT_LIGHTS_VERSION),
  bodies: z.array(
    z.strictObject({
      bmd: z.string().regex(/^[a-z0-9_/]+\.bmd$/),
      bob: z.number().int().nonnegative(),
      openings: z.array(NightOpening),
    }),
  ),
  vehicles: z.array(VehicleLantern).default([]),
});

export interface NightLightRows {
  readonly nightLights: NightLights[];
  readonly vehicleLanterns: VehicleLantern[];
}

/** Reads the pack's optional night lights file; a broken rule in it stops the build. */
export async function loadNightLights(roots: SourceRoots): Promise<NightLightRows> {
  const path = await resolveSourceFile(roots, NIGHT_LIGHTS_FILE);
  if (path === undefined) return { nightLights: [], vehicleLanterns: [] };
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(await readSourceFile(roots, path)));
  } catch (err) {
    throw new Error(`${NIGHT_LIGHTS_FILE}: invalid JSON: ${errorMessage(err)}`);
  }
  return parseNightLights(json);
}

export function parseNightLights(json: unknown): NightLightRows {
  const parsed = NightLightsDocument.safeParse(json);
  if (!parsed.success) throw new Error(`${NIGHT_LIGHTS_FILE}: ${z.prettifyError(parsed.error)}`);
  const seen = new Set<string>();
  const once = (what: string): void => {
    if (seen.has(what)) throw new Error(`${NIGHT_LIGHTS_FILE}: ${what} is listed twice`);
    seen.add(what);
  };
  for (const { vehicleType, tribes } of parsed.data.vehicles) {
    if (tribes === undefined) once(`vehicle type ${vehicleType}`);
    for (const tribe of tribes ?? []) once(`vehicle type ${vehicleType} of tribe ${tribe}`);
  }
  return {
    nightLights: parsed.data.bodies.map(({ bmd, bob, openings }) => {
      once(`${bmd} bob ${bob}`);
      return { bmd, bobId: bob, openings };
    }),
    vehicleLanterns: parsed.data.vehicles,
  };
}
