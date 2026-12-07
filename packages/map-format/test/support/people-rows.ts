import { type PeopleRows, UNARMED_SOLDIER_JOB } from '@open-northland/data';

/** An invented pack's names, as far as its people are read from them. */
export interface InventedPeople {
  readonly tribes: readonly string[];
  /** The tribes with an animal record. */
  readonly animals?: readonly string[];
  /** The tribes that are monsters: each has no form but its unarmed one. */
  readonly monsters?: readonly string[];
  readonly jobs: readonly string[];
  readonly goods: readonly string[];
  readonly vehicles?: readonly string[];
  /** The soldier class every people fights each weapon good as. */
  readonly classes?: Readonly<Record<string, string>>;
}

/** The type id each invented name takes, counted from 1 in its list. */
export const typed = (names: readonly string[]) => names.map((id, index) => ({ typeId: index + 1, id }));
const typeOf = (names: readonly string[], name: string): number => names.indexOf(name) + 1;

/**
 * The rows the people of an invented pack are read from: every tribe that is no animal and no monster
 * is a people that offers every job, each class descends from the unarmed soldier, and each people
 * binds each weapon to its class. The animals' records come beside them, as the content's do.
 */
export function peopleRows(names: InventedPeople) {
  const { tribes, animals = [], monsters = [], jobs, goods, vehicles = [], classes = {} } = names;
  const unarmed = typeOf(jobs, UNARMED_SOLDIER_JOB);
  const classJobs = new Set(Object.values(classes));
  const peoples = tribes.filter((tribe) => !animals.includes(tribe) && !monsters.includes(tribe));
  return {
    tribes: typed(tribes).map((tribe) => {
      if (monsters.includes(tribe.id))
        return {
          ...tribe,
          kind: 'monster',
          permissions: { job: [unarmed], house: [] },
          monster: { forms: [{ jobType: unarmed, species: tribe.id }] },
        };
      return { ...tribe, kind: animals.includes(tribe.id) ? 'animal' : 'civilization' };
    }),
    jobs: typed(jobs).map((job) => (classJobs.has(job.id) ? { ...job, baseJob: unarmed } : job)),
    goods: typed(goods),
    vehicles: typed(vehicles),
    animals: animals.map((species) => ({ tribeType: typeOf(tribes, species) })),
    weapons: peoples.flatMap((tribe) =>
      Object.entries(classes).map(([weapon, job]) => ({
        tribeType: typeOf(tribes, tribe),
        goodType: typeOf(goods, weapon),
        jobType: typeOf(jobs, job),
      })),
    ),
  } satisfies PeopleRows & { readonly animals: readonly { readonly tribeType: number }[] };
}
