import { type CustomPeople, customBuildingSetId } from '@open-northland/data';
import type { MapContentNames } from './names.js';

/**
 * `names` with every custom people of a map added to the content names a script is validated
 * against. A custom people takes its base people's soldier classes, offers every person job and
 * brings its own building set with a look for each building it may build: the compiled content
 * narrows those by the people's own rules, while the format only needs names that exist so a map
 * naming its own people reads.
 */
export function withCustomPeopleNames(
  names: MapContentNames,
  peoples: readonly CustomPeople[] | undefined,
): MapContentNames {
  if (peoples === undefined || peoples.length === 0) return names;
  const known = new Set(names.tribes);
  const allJobs = names.people.jobs.map((job) => job.job);
  const tribes = [...names.tribes];
  const peopleRows = [...names.people.peoples];
  const classes = [...names.people.classes];
  const buildingSets = [...names.buildingSets];
  const buildingLooks = [...names.buildingLooks];
  const setOf = new Set(buildingSets);
  for (const people of peoples) {
    if (!known.has(people.id)) {
      known.add(people.id);
      tribes.push(people.id);
    }
    if (!peopleRows.some((row) => row.tribe === people.id)) {
      peopleRows.push({ tribe: people.id, offers: allJobs });
    }
    if (!classes.some((row) => row.tribe === people.id)) {
      classes.push(
        ...names.people.classes
          .filter((row) => row.tribe === people.base)
          .map((row) => ({ ...row, tribe: people.id })),
      );
    }
    const setId = customBuildingSetId(people);
    if (!setOf.has(setId)) {
      setOf.add(setId);
      buildingSets.push(setId);
    }
    for (const selection of people.buildings.allowed) {
      const houseType = names.buildingTypes?.[selection] ?? names.buildings[selection];
      if (houseType === undefined) continue;
      if (buildingLooks.some((look) => look.set === setId && look.houseType === houseType)) {
        continue;
      }
      buildingLooks.push({ set: setId, houseType, stages: 1 });
    }
  }
  return {
    ...names,
    tribes,
    people: { ...names.people, peoples: peopleRows, classes },
    buildingSets,
    buildingLooks,
  };
}
