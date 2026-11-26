import type { ContentSet } from '@open-northland/data';
import type { SentenceNames } from '@open-northland/editor/rules';
import { localizedBuildingName } from '../../../../catalog/building-i18n.js';
import type { UiString } from '../../../../content/gui/gfx.js';
import { technologyName } from '../../../../game/technology.js';
import { diplomacyStanceText } from '../../../../hud/dom/diplomacy-window/model.js';
import { goodName, messages } from '../../../../i18n/index.js';

/** What a rule's sentence names from the data pack and the game's catalogues, the same on every map. */
export type ContentNames = Pick<SentenceNames, 'content' | 'building' | 'stance' | 'sound'>;

/** The game's string tables, in the singular: the tribes names the animal species the app's catalogue
 *  leaves out, the jobs every job, soldier classes, heroes and animal ages among them. */
const TRIBES_TABLE = 'tribes';
const JOBS_TABLE = 'jobs';

interface Typed {
  readonly id: string;
  readonly typeId: number;
  readonly name?: string | undefined;
}

const byId = <Row extends Typed>(rows: readonly Row[]): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

/**
 * The names of `content` in the shown language: a tribe, good or building as the game's catalogues
 * name it, a species, age or job as the game's string tables do, a building record with its level as
 * the catalogue names that level. A landscape graphic and a sound keep the data's own name, which no
 * catalogue translates. A name the content lacks reads as it is stored.
 */
export function contentNames(content: ContentSet, uiString: UiString): ContentNames {
  const tribes = byId(content.tribes);
  const jobs = byId(content.jobs);
  const vehicles = byId(content.vehicles);
  const buildings = byId(content.buildings);
  const buildingTypes = new Map(content.buildings.map((row) => [row.typeId, row]));
  const goods = byId(content.goods);
  /** A `[GfxHouse]` record's building type per level. */
  const houses = new Map<string, Map<number, number>>();
  for (const { editName, level, typeId } of content.buildingBobs) {
    if (editName === undefined) continue;
    const levels = houses.get(editName) ?? new Map<number, number>();
    houses.set(editName, levels.set(level, typeId));
  }
  // A script's sound id plays the group the game binds it to: each `LogicSoundType` line of a named
  // group binds it, a later group taking a repeated id (`buildSoundIndex`).
  const sounds = new Map<number, string>();
  for (const group of content.sounds.staticGroups) {
    if (group.name.trim() === '') continue;
    for (const id of group.logicSoundTypes) sounds.set(id, group.name);
  }
  const tribeNames: Readonly<Record<number, string | undefined>> = messages().tribeNames;
  const buildingName = (row: Typed): string => localizedBuildingName(row.id, row.name ?? row.id);

  const tribe = (slug: string): string => {
    const row = tribes.get(slug);
    if (row === undefined) return slug;
    return tribeNames[row.typeId] ?? uiString(TRIBES_TABLE, row.typeId, row.name ?? slug);
  };
  const job = (slug: string): string => {
    const row = jobs.get(slug);
    if (row === undefined) return slug;
    return uiString(JOBS_TABLE, row.typeId, technologyName(content, 'job', row.typeId) ?? row.name ?? slug);
  };
  const named = <Row extends Typed>(
    rows: ReadonlyMap<string, Row>,
    slug: string,
    name: (row: Row) => string,
  ) => {
    const row = rows.get(slug);
    return row === undefined ? slug : name(row);
  };

  return {
    content(kind, name) {
      switch (kind) {
        case 'tribe':
          return tribe(name);
        case 'job':
          return job(name);
        case 'vehicleType':
          // Every vehicle is also a good of the same slug, whose catalogue entry names it.
          return named(vehicles, name, goodName);
        case 'good':
          return named(goods, name, goodName);
        case 'houseType':
          return named(buildings, name, buildingName);
        case 'landscape':
          return name;
      }
    },
    building(house, level) {
      const levels = houses.get(house);
      if (levels === undefined) return house;
      const type = levels.get(level ?? Math.min(...levels.keys()));
      const row = type === undefined ? undefined : buildingTypes.get(type);
      return row === undefined ? house : buildingName(row);
    },
    stance: (stance) => diplomacyStanceText(uiString, stance),
    sound: (id) => sounds.get(id),
  };
}
