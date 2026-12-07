import {
  CIVILIAN_PROFESSION,
  ContentName,
  FEMALE_SEX,
  HERO_PROFESSION,
  PERSON_STAGES,
  PersonEquipment,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { z } from 'zod';

/**
 * Who a person is: a profession, which is `civilian`, `soldier`, `hero` or a trade's slug; a hero's
 * name; a civilian's stage of life, absent for a grown one, and sex, absent for a man.
 */
export const identityFields = {
  profession: ContentName,
  hero: ContentName.optional(),
  stage: z.enum(PERSON_STAGES).optional(),
  sex: z.literal(FEMALE_SEX).optional(),
};

/** The fields an identity is checked by, wherever it stands. */
interface NamedIdentity {
  readonly profession: string;
  readonly hero?: string | undefined;
  readonly stage?: string | undefined;
  readonly sex?: string | undefined;
}

/** The rules of an identity's shape, each with what a document breaking it is refused for. */
export const heroIsNamed = ({ profession, hero }: NamedIdentity): boolean =>
  (profession === HERO_PROFESSION) === (hero !== undefined);
export const onlyCivilianGrows = ({ profession, stage, sex }: NamedIdentity): boolean =>
  profession === CIVILIAN_PROFESSION || (stage === undefined && sex === undefined);
export const onlySoldierIsArmed = (profession: string, weapon: string | undefined): boolean =>
  profession === SOLDIER_PROFESSION || weapon === undefined;
/** A hero's look is his people's, so he never takes the people of a seat. */
export const heroHasPeople = ({
  profession,
  tribe,
}: NamedIdentity & { readonly tribe?: string | undefined }): boolean =>
  profession !== HERO_PROFESSION || tribe !== undefined;

export const HERO_NAMED = 'names a hero exactly when its profession is hero';
export const ONLY_CIVILIAN_GROWS = 'gives a stage or a sex to another profession than civilian';
export const ONLY_SOLDIER_ARMED = 'gives a weapon to another profession than soldier';
export const HERO_HAS_PEOPLE = 'names a hero without his people';

/** An identity where no equipment stands beside it: a soldier's weapon good is its own field. */
export const Identity = z
  .strictObject({ ...identityFields, weapon: ContentName.optional() })
  .refine(heroIsNamed, HERO_NAMED)
  .refine(onlyCivilianGrows, ONLY_CIVILIAN_GROWS)
  .refine(({ profession, weapon }) => onlySoldierIsArmed(profession, weapon), ONLY_SOLDIER_ARMED);
export type Identity = z.infer<typeof Identity>;

/** A monster by its species, or a person of a people: of `tribe`, or without one of the people of the
 *  seat the figure is made for. */
export const Figure = z.union([
  z.strictObject({ species: ContentName }),
  z
    .strictObject({ tribe: ContentName.optional(), ...identityFields, weapon: ContentName.optional() })
    .refine(heroIsNamed, HERO_NAMED)
    .refine(onlyCivilianGrows, ONLY_CIVILIAN_GROWS)
    .refine(({ profession, weapon }) => onlySoldierIsArmed(profession, weapon), ONLY_SOLDIER_ARMED)
    .refine(heroHasPeople, HERO_HAS_PEOPLE),
]);
export type Figure = z.infer<typeof Figure>;

/** The lines that permit, discover or ask of a profession: a soldier's is one job whatever he carries,
 *  so their figure names no weapon. */
export const UNARMED_FIGURE_LINES: ReadonlySet<string> = new Set([
  'allowProfession',
  'discoverProfession',
  'professionDiscovered',
]);
export const PROFESSION_LINE_ARMED =
  'names a weapon on a line that permits, discovers or asks of a profession';

/** What a placed person holds from the start: the pack's slots, and a soldier's weapon good. */
export const PersonKit = z
  .strictObject({ weapon: ContentName.optional(), ...PersonEquipment.shape })
  .refine((kit) => Object.values(kit).some((held) => held !== undefined), 'holds nothing');
export type PersonKit = z.infer<typeof PersonKit>;
