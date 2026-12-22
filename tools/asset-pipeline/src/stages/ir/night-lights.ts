import { type NightLights, NightOpening } from '@open-northland/data';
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
});

/** Reads the pack's optional night lights file; a broken rule in it stops the build. */
export async function loadNightLights(roots: SourceRoots): Promise<NightLights[]> {
  const path = await resolveSourceFile(roots, NIGHT_LIGHTS_FILE);
  if (path === undefined) return [];
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(await readSourceFile(roots, path)));
  } catch (err) {
    throw new Error(`${NIGHT_LIGHTS_FILE}: invalid JSON: ${errorMessage(err)}`);
  }
  return parseNightLights(json);
}

export function parseNightLights(json: unknown): NightLights[] {
  const parsed = NightLightsDocument.safeParse(json);
  if (!parsed.success) throw new Error(`${NIGHT_LIGHTS_FILE}: ${z.prettifyError(parsed.error)}`);
  const seen = new Set<string>();
  return parsed.data.bodies.map(({ bmd, bob, openings }) => {
    const body = `${bmd} bob ${bob}`;
    if (seen.has(body)) throw new Error(`${NIGHT_LIGHTS_FILE}: ${body} is listed twice`);
    seen.add(body);
    return { bmd, bobId: bob, openings };
  });
}
