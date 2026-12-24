import { z } from 'zod';
import { AssetId } from './schema/maps/ids.js';

/** The most custom peoples a map may hold. */
export const MAX_CUSTOM_PEOPLES = 32;
/** The most names one sex's list of a custom people may hold. */
export const MAX_CUSTOM_PEOPLE_NAMES = 512;

/** A custom people's slug: lowercase words joined by hyphens, at most 48 characters. */
export const CustomPeopleId = z
  .string()
  .min(1)
  .max(48)
  .refine((id) => /^[a-z][a-z0-9-]*$/.test(id), 'Use lowercase letters, digits and hyphens');

const nameWord = z
  .string()
  .min(1)
  .max(32)
  .refine(
    (name) => name === name.trim() && name === name.normalize('NFC') && !/[\p{Cc}\p{Cf}\s]/u.test(name),
    'Names must be normalized single words without control characters',
  );

const Names = z
  .array(nameWord)
  .min(1)
  .max(MAX_CUSTOM_PEOPLE_NAMES)
  .refine(
    (names) => new Set(names.map((name) => name.toLowerCase())).size === names.length,
    'Names must be unique within a list',
  );

/** Where a custom people's settler names come from: another people's lists or its own two lists. */
export const CustomPeopleNames = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('source'), tribe: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal('own'), male: Names, female: Names }),
]);
export type CustomPeopleNames = z.infer<typeof CustomPeopleNames>;

/** The icon a custom people shows in the lobby: another content people's emblem or one of the map's
 *  pictures. A custom people without one falls back to its base people's emblem. */
export const CustomPeopleIcon = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('people'), tribe: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal('picture'), asset: AssetId }),
]);
export type CustomPeopleIcon = z.infer<typeof CustomPeopleIcon>;

/** A palette the imported graphic is recoloured with, named as the base graphic's palettes are. */
export const CustomGraphicPalette = z.strictObject({
  name: z.string().min(1).max(64),
  /** The 256-entry RGB palette, base64, with the same layout as the served atlas's palettes. */
  palette: z.string().min(1),
});
export type CustomGraphicPalette = z.infer<typeof CustomGraphicPalette>;

/** One `.bmd` graphic imported into a map in place of a base graphic of the same format. */
export const CustomGraphic = z.strictObject({
  asset: AssetId,
  /** The base graphic's file name, such as `cr_hum_body_00.bmd` or `ls_houses_viking.bmd`. */
  source: z.string().min(1).max(256),
  /** The palettes the base graphic's served stems carry; empty for a shadow silhouette. */
  palettes: z.array(CustomGraphicPalette).max(64),
  /** Whether the file replaces a shadow silhouette rather than a body or head graphic. */
  shadow: z.boolean(),
});
export type CustomGraphic = z.infer<typeof CustomGraphic>;

/** Which half of a job's `jobGraphics` record an art slot draws. */
export const CustomPeopleArtPart = z.enum(['body', 'head']);
export type CustomPeopleArtPart = z.infer<typeof CustomPeopleArtPart>;

/** One settler-art slot: a job's body or heads from another people or from imported files. */
export const CustomPeopleArtistSlot = z
  .strictObject({
    /** The base people's job whose `jobGraphics` record the slot draws. */
    job: z.number().int().nonnegative(),
    part: CustomPeopleArtPart,
    /** Content people whose job graphics draw the slot; absent for the base people. */
    tribe: z.string().min(1).max(64).optional(),
    /** Imported `.bmd` files replacing the slot's files, in order; one for a body, many for heads. */
    graphics: z.array(CustomGraphic).max(64).optional(),
  })
  .superRefine((slot, ctx) => {
    if (slot.tribe !== undefined && slot.graphics !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['graphics'],
        message: 'a slot names either a people or custom graphics',
      });
    }
    if (slot.part === 'body' && (slot.graphics?.length ?? 0) > 1) {
      ctx.addIssue({ code: 'custom', path: ['graphics'], message: 'a body slot takes one graphic' });
    }
  });
export type CustomPeopleArtistSlot = z.infer<typeof CustomPeopleArtistSlot>;

/** Which art draws a custom people's settlers: another people's art or the map's own graphics. */
export const CustomPeopleArtist = z
  .strictObject({
    tribe: z.string().min(1).max(64).optional(),
    /** Custom `.bmd` files replacing the base people's settler graphics, by base file name. */
    graphics: z.array(CustomGraphic).max(128).optional(),
    /** Per-job overrides: each job's body or heads from another people or from imported files. */
    slots: z.array(CustomPeopleArtistSlot).max(512).optional(),
  })
  .superRefine((artist, ctx) => {
    const seen = new Set<string>();
    for (const [at, slot] of (artist.slots ?? []).entries()) {
      const key = `${slot.job}:${slot.part}`;
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', path: ['slots', at], message: 'listed twice' });
      }
      seen.add(key);
    }
  });
export type CustomPeopleArtist = z.infer<typeof CustomPeopleArtist>;

/** One building type's chosen art source within a custom people's building set. */
export const CustomBuildingLook = z.strictObject({
  typeId: z.number().int().nonnegative(),
  /** The people whose building art draws this type; the custom people's base people when absent. */
  tribe: z.string().min(1).max(64).optional(),
  /** A custom `.bmd` replacing the building's base body graphic. */
  custom: CustomGraphic.optional(),
});
export type CustomBuildingLook = z.infer<typeof CustomBuildingLook>;

/** The buildings a custom people may build and the art of each. */
export const CustomPeopleBuildings = z.strictObject({
  /** Building type ids the people may build, each once. */
  allowed: z.array(z.number().int().nonnegative()).max(512),
  looks: z.array(CustomBuildingLook).max(512),
});
export type CustomPeopleBuildings = z.infer<typeof CustomPeopleBuildings>;

/**
 * One people the map defines itself: rules and a starting look copied from the content's people
 * named in `base`, with its own name list, settler art, building art and buildable buildings.
 */
export const CustomPeople = z
  .strictObject({
    id: CustomPeopleId,
    /** The numeric tribe id the compiled content gives the people; unique within the map. */
    typeId: z.number().int().min(1),
    /** The name the editor and the lobby show. */
    name: z.string().min(1).max(64),
    /** The content people whose rules the custom people copies; a content people's slug. */
    base: z.string().min(1).max(64),
    /** The lobby emblem; the base people's emblem when absent. */
    icon: CustomPeopleIcon.optional(),
    names: CustomPeopleNames,
    /** Which people's settlers draw for this people. */
    settlerArt: CustomPeopleArtist,
    buildings: CustomPeopleBuildings,
  })
  .superRefine((people, ctx) => {
    const allowed = new Set<number>();
    for (const [at, typeId] of people.buildings.allowed.entries()) {
      if (allowed.has(typeId)) {
        ctx.addIssue({ code: 'custom', path: ['buildings', 'allowed', at], message: 'listed twice' });
      }
      allowed.add(typeId);
    }
    const seen = new Set<number>();
    for (const [at, look] of people.buildings.looks.entries()) {
      if (seen.has(look.typeId)) {
        ctx.addIssue({ code: 'custom', path: ['buildings', 'looks', at, 'typeId'], message: 'listed twice' });
      }
      seen.add(look.typeId);
    }
  });
export type CustomPeople = z.infer<typeof CustomPeople>;

/** The building set id compiled for a custom people; public to map validation and the compiler. */
export function customBuildingSetId(people: Pick<CustomPeople, 'id' | 'typeId'>): string {
  return `custom_${people.id.replace(/-/g, '_')}_${people.typeId}`;
}
