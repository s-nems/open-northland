import { z } from 'zod';
import { PERSON_STAGES } from '../../catalog/person-identities.js';
import { PlacedConditionPct, PlacedHitpoints, PlacedScalePct } from '../actors/body.js';
import { EQUIP_MISC_PLACES } from '../actors/equipment.js';

/**
 * The map's authored entity placements, as a script document lowers its units: one lane per
 * `StaticObjects` verb. A building is its identity; every other name stays a string (a `sethuman` role
 * a `[jobtype]` name) and coordinates stay half-cells; all resolve to sim typeIds at load.
 *
 * `missionId` is the mission object id the map's `[MissionData]` goals and results address the
 * placement by; ids are not unique, one names a group.
 */

/** Absent when the verb wrote the corpus's "carries nothing" zero, as every id and mask column does. */
const MissionObjectId = z.number().int().nonnegative().optional();

/** The role an `attachtohouse` row's third column gives. Original behavior: the row attaches the settler
 *  as a home's resident, a workplace's worker or a construction site's builder, a building that cannot
 *  take him so attaches nothing, and any other value attaches nothing. */
export const ATTACH_ROLE = { home: 1, work: 2, builder: 4 } as const;

/** The experience track of a settler's one fight counter: our own number, past the original's fight
 *  and training tracks 71..77, so no content track takes it. */
export const PERSONAL_FIGHT_TRACK = 78;
/** Full fight experience: the points the personal fight counter holds at most. Our rule. */
export const FIGHT_EXPERIENCE_FULL = 100;
/** Points of a person's personal fight counter, none to full. */
export const FightExperiencePoints = z.number().int().min(0).max(FIGHT_EXPERIENCE_FULL);
/** The experience track of a catapult commander's aim: `logicdefines.inc`'s
 *  `JOB_EXPERIENCE_TYPE_FIGHT_CATAPULT`. */
export const CATAPULT_FIGHT_TRACK = 76;

/** Authored starting stock, the `addgoods` run after a `sethouse` or `setvehicle`: goodtype names
 *  verbatim, with the rare numeric variant kept as a digit string and resolved by typeId at load. */
const AuthoredGoods = z
  .array(z.strictObject({ name: z.string(), count: z.number().int().positive() }))
  .optional();

const HalfCell = z.strictObject({ hx: z.number().int().nonnegative(), hy: z.number().int().nonnegative() });

export const TerrainEntities = z.strictObject({
  /**
   * `sethouse` placements: the building's type, set, variant and stage pick its look, and the look its
   * house record. `player` is 0-based like `sethuman`'s.
   */
  buildings: z
    .array(
      z.strictObject({
        houseType: z.string(),
        set: z.string(),
        variant: z.string().optional(),
        stage: z.number().int().nonnegative(),
        player: z.number().int().nonnegative(),
        hx: z.number().int().nonnegative(),
        hy: z.number().int().nonnegative(),
        missionId: MissionObjectId,
        goods: AuthoredGoods,
        /** The share of its hit points it starts with, which no `StaticObjects` verb writes: only a map
         *  made in the editor carries it. */
        conditionPct: PlacedConditionPct.optional(),
        /** Its own pool of hit points in place of its type's, which no `StaticObjects` verb writes either. */
        hitpoints: PlacedHitpoints.optional(),
        /** It never rises to a higher tier, which no `StaticObjects` verb writes either. */
        noUpgrade: z.literal(true).optional(),
        /** Its stock has no ceiling per good it takes, which no `StaticObjects` verb writes either. */
        noStockLimit: z.literal(true).optional(),
      }),
    )
    .default([]),
  /** `sethuman` placements: tribe + `[jobtype]` role names; `player` is the verb's first value (0-based). A
   *  person's role is his profession's job, with his stage, a woman's sex and a hero's name beside it; a
   *  monster names its species and no role, its tribe the species'. */
  humans: z
    .array(
      z
        .strictObject({
          tribe: z.string(),
          role: z.string().optional(),
          stage: z.enum(PERSON_STAGES).optional(),
          female: z.literal(true).optional(),
          hero: z.string().optional(),
          /** A monster's species by name. */
          species: z.string().optional(),
          /** Of the people his tribe names rather than of his seat's (`figureMembership`): a seat's change of
           *  nation leaves him as he is. */
          pinned: z.literal(true).optional(),
          player: z.number().int().nonnegative(),
          hx: z.number().int().nonnegative(),
          hy: z.number().int().nonnegative(),
          missionId: MissionObjectId,
          /** The 32-bit behaviour mask the `*BehaviourFlag` results share. */
          behaviourFlags: z.number().int().nonnegative().optional(),
          /** The good this settler is set to gather or, posted to a workshop, to make: the
           *  `setproducedgood` in its `sethuman` block (goodtype name verbatim). Absent = every good a
           *  gatherer's trade may harvest, and the product a fresh hire starts on. */
          producedGood: z.string().optional(),
          /** The buildings this settler is authored into (`attachtohouse`), each naming a `sethouse` anchor
           *  half-cell, with the role it attaches him in ({@link ATTACH_ROLE}). */
          attach: z
            .array(
              z.strictObject({
                hx: z.number().int().nonnegative(),
                hy: z.number().int().nonnegative(),
                role: z.number().int().nonnegative(),
              }),
            )
            .optional(),
          /** The vehicle this settler crews (`attachtovehicle`), by the `setvehicle` half-cell it stands on;
           *  `inside` when a `moveintovehicle` follows, which boards the settler off the map. */
          boardVehicleAt: z
            .strictObject({
              hx: z.number().int().nonnegative(),
              hy: z.number().int().nonnegative(),
              inside: z.boolean(),
            })
            .optional(),
          /** Starting experience (`setexpierence`) per `humanjobexperiencetype` track, in the unit of the
           *  tribe's `needfor*` amounts; a repeated track adds up. */
          experience: z
            .array(
              z.strictObject({
                track: z.number().int().nonnegative(),
                amount: z.number().int().positive(),
              }),
            )
            .optional(),
          /** What the settler holds from the start, goodtype names by slot: a soldier's weapon, and what
           *  no `StaticObjects` verb writes, which only a map made in the editor carries. */
          equipment: z
            .strictObject({
              weapon: z.string().optional(),
              armor: z.string().optional(),
              boots: z.string().optional(),
              tool: z.string().optional(),
              misc: z.array(z.string()).max(EQUIP_MISC_PLACES).optional(),
            })
            .optional(),
          /** The settler's own hit point pool and drawn size in percent, which no `StaticObjects` verb
           *  writes either: only a map made in the editor carries them. */
          hitpoints: PlacedHitpoints.optional(),
          scalePct: PlacedScalePct.optional(),
          /** His blows and shots chill what they hit; only a map made in the editor carries it. */
          frostBlows: z.literal(true).optional(),
        })
        .refine((human) => (human.role === undefined) !== (human.species === undefined), {
          message: 'a person names his role and a monster its species, never both',
        }),
    )
    .default([]),
  /** `setanimal` placements: the species is the verb's `[animaltype]` tribe (e.g. `hares`), and
   *  `player` 20 is the wild owner the corpus uses for all but a few hundred herds. */
  animals: z
    .array(
      z.strictObject({
        species: z.string(),
        player: z.number().int().nonnegative(),
        hx: z.number().int().nonnegative(),
        hy: z.number().int().nonnegative(),
        missionId: MissionObjectId,
        /** The verb's last column, the animal's flags word, verbatim; the sim reads its bits. */
        behaviour: z.number().int().nonnegative().optional(),
        /** It stands on its own point; only a map made in the editor carries it. */
        holdsPlace: z.literal(true).optional(),
      }),
    )
    .default([]),
  /** `setvehicle` placements: tribe + `[vehicletype]` name; the verb's optional eighth column is unread. */
  vehicles: z
    .array(
      z.strictObject({
        tribe: z.string(),
        type: z.string(),
        player: z.number().int().nonnegative(),
        hx: z.number().int().nonnegative(),
        hy: z.number().int().nonnegative(),
        missionId: MissionObjectId,
        goods: AuthoredGoods,
      }),
    )
    .default([]),
  /** `setguide` placements: the signposts `DetectGuide` looks for. The verb carries no name. */
  guides: z
    .array(
      z.strictObject({
        player: z.number().int().nonnegative(),
        hx: z.number().int().nonnegative(),
        hy: z.number().int().nonnegative(),
      }),
    )
    .default([]),
  /** The `marry` and `childOfWoman` lines in source order, each naming two placed humans by the
   *  half-cells they were placed on, verbatim: the woman first for `marry`, the child first for
   *  `childOfWoman`. */
  familyLinks: z
    .array(
      z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('marry'), woman: HalfCell, man: HalfCell }),
        z.strictObject({ kind: z.literal('childOfWoman'), child: HalfCell, woman: HalfCell }),
      ]),
    )
    .default([]),
});
export type TerrainEntities = z.infer<typeof TerrainEntities>;
