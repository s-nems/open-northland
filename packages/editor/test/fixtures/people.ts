import {
  CIVILIAN_JOBS,
  CIVILIAN_PROFESSION,
  HERO_JOBS,
  HERO_PROFESSION,
  type PeopleIndex,
  type PeopleTable,
  type PersonJob,
  peopleIndex,
  SOLDIER_PROFESSION,
  UNARMED_SOLDIER_JOB,
} from '@open-northland/data';
import { type JobOf, jobOfPerson, placedAs } from '../../src/objects/played.js';

const PEOPLES = ['viking', 'frank', 'saracen'] as const;
const TRADES = [
  'carrier',
  'builder',
  'collector',
  'scout',
  'farmer',
  'miller',
  'baker',
  'smith',
  'druid',
  'woodcutter',
] as const;
/** The soldier class every people of the fixture fights each weapon good as. */
const CLASSES = {
  sword_short: 'soldier_sword_short',
  sword_long: 'soldier_sword_long',
  bow_short: 'soldier_bow_short',
  bow_long: 'soldier_bow_long',
} as const;

const JOBS: readonly PersonJob[] = [
  ...CIVILIAN_JOBS.map((row) => ({ ...row, profession: CIVILIAN_PROFESSION })),
  ...TRADES.map((job) => ({ job, profession: job })),
  { job: UNARMED_SOLDIER_JOB, profession: SOLDIER_PROFESSION },
  ...Object.values(CLASSES).map((job) => ({ job, profession: SOLDIER_PROFESSION, armed: true as const })),
  ...HERO_JOBS.map(({ job, hero }) => ({ job, profession: HERO_PROFESSION, hero })),
];

/**
 * The people of the tests' content: three peoples that offer every job and bind every weapon to the
 * same class, a werewolf of one form, a weresnake of two, and two animal tribes.
 */
export const PEOPLE_TABLE: PeopleTable = {
  jobs: JOBS,
  classes: PEOPLES.flatMap((tribe) =>
    Object.entries(CLASSES).map(([weapon, job]) => ({ tribe, weapon, job })),
  ),
  peoples: PEOPLES.map((tribe) => ({ tribe, offers: JOBS.map((row) => row.job) })),
  monsters: [
    { species: 'werewolf', tribe: 'werewolf', job: UNARMED_SOLDIER_JOB },
    { species: 'weresnake', tribe: 'weresnake', job: UNARMED_SOLDIER_JOB },
    { species: 'weresnake_bear', tribe: 'weresnake', job: CLASSES.sword_long },
  ],
  animals: ['wolves', 'bears'],
};

export const PEOPLE: PeopleIndex = peopleIndex(PEOPLE_TABLE);

/** The job the fixture's content plays a placed person as. */
export const JOB_OF: JobOf = jobOfPerson(PEOPLE);

const OWN_PEOPLE = 'viking';

/** What a person of his seat's people, the vikings, holds to be played as `job`. */
export function playedAs(job: string) {
  const placed = placedAs({ tribe: OWN_PEOPLE, job }, 0, OWN_PEOPLE, PEOPLE);
  if (placed?.kind !== 'person') throw new Error(`no person is played as ${job}`);
  const { kind: _kind, seat: _seat, ...held } = placed;
  return held;
}
