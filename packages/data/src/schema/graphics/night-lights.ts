import { z } from 'zod';

/** What shines on a drawn body: a lit window, an open doorway, a fire of its own or a hung lamp. */
export const NightLightKind = z.enum(['window', 'door', 'fire', 'lantern']);
export type NightLightKind = z.infer<typeof NightLightKind>;

/** Whether a window's glass is the darker or the lighter part of the pixels inside its outline. */
export const WindowPanes = z.enum(['dark', 'light']);
export type WindowPanes = z.infer<typeof WindowPanes>;

const COORDINATES_PER_CORNER = 2;
const MIN_CORNERS = 3;

/** One opening on a body, traced by hand on the drawn sprite. */
export const NightOpening = z
  .strictObject({
    kind: NightLightKind,
    panes: WindowPanes.optional(),
    /** Its corners in order, `x, y` after `x, y`: whole px from the body bob's draw anchor, +y down. */
    outline: z
      .array(z.number().int())
      .min(MIN_CORNERS * COORDINATES_PER_CORNER)
      .refine((outline) => outline.length % COORDINATES_PER_CORNER === 0, 'an outline is x, y pairs'),
  })
  .refine((opening) => (opening.kind === 'window') === (opening.panes !== undefined), {
    message: 'a window names its panes, and nothing else does',
  });
export type NightOpening = z.infer<typeof NightOpening>;

/** Where one drawn body shines at night, whatever draws it: a building or a map object. A body
 *  with no row, or with no opening, stays dark. */
export const NightLights = z.strictObject({
  /** The body bob set, in the form the graphics records' `bmd` takes. */
  bmd: z.string(),
  bobId: z.number().int().nonnegative(),
  openings: z.array(NightOpening),
});
export type NightLights = z.infer<typeof NightLights>;

const VEHICLE_DIRECTIONS = 8;

/** The lantern hung on a vehicle, which no sprite draws: its place in each movement direction of the
 *  vehicle's graphics rows, `[x, y]` whole px from the bob's draw anchor, +y down. */
export const VehicleLantern = z.strictObject({
  vehicleType: z.number().int().positive(),
  places: z.array(z.tuple([z.number().int(), z.number().int()])).length(VEHICLE_DIRECTIONS),
});
export type VehicleLantern = z.infer<typeof VehicleLantern>;
