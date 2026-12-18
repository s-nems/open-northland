import { staticGroupsByLogicSoundType } from '@open-northland/audio';
import { localizedBuildingName } from '@open-northland/content/catalog/building-i18n';
import type { UiString } from '@open-northland/content/gui/gfx';
import { buildingLabelsFromContent } from '@open-northland/content/labels';
import { chestKindByLogicType } from '@open-northland/content/map/resources';
import {
  CHEST_TYPES,
  type ChestKind,
  type ContentSet,
  logicSoundCode,
  peopleIndex,
  peopleTable,
} from '@open-northland/data';
import type { SentenceNames } from '@open-northland/editor/rules';
import { goodName, messages } from '@open-northland/i18n';
import { chestRewardLabel } from '@open-northland/world/game/chest-reward';
import { diplomacyStanceText } from '@open-northland/world/game/names';
import { technologyName } from '@open-northland/world/game/technology';

/** What a rule's sentence names from the data pack and the game's catalogues, the same on every map,
 *  with the content's people, which say the job a line's figure is played as, and the looks the clothing
 *  pick names. */
export type ContentNames = Pick<
  SentenceNames,
  'content' | 'stance' | 'sound' | 'chestType' | 'people' | 'clothing'
>;
/** {@link ContentNames} but the looks, which the player choices they are named from come after. */
export type CatalogueNames = Omit<ContentNames, 'clothing'>;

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
 * name it, a species, age or job as the game's string tables do, a landscape graphic as the Obiekty
 * catalogue labels it (`landscapeLabel`). A sound keeps the data's own name, which no catalogue
 * translates, of the group the game plays for it. A name the content lacks reads as it is stored.
 */
export function contentNames(
  content: ContentSet,
  uiString: UiString,
  landscapeLabel: (graphic: string) => string | undefined,
): CatalogueNames {
  const tribes = byId(content.tribes);
  const jobs = byId(content.jobs);
  const vehicles = byId(content.vehicles);
  const buildings = byId(content.buildings);
  const goods = byId(content.goods);
  const sounds = staticGroupsByLogicSoundType(content.sounds);
  const chestKinds = chestKindsByGraphic(content);
  const buildingLabels = buildingLabelsFromContent(content);
  // A chest's reward names a paper as the game hands it out with papers allowed.
  const chestNaming = {
    content,
    uiString,
    buildingLabel: (typeId: number) => buildingLabels.get(typeId),
    papersBanned: () => false,
  };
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
          return landscapeLabel(name) ?? name;
      }
    },
    stance: (stance) => diplomacyStanceText(uiString, stance),
    sound: (sound) => sounds.get(logicSoundCode(sound))?.name,
    chestType: (contents, object) => {
      const kind = (object === null ? undefined : chestKinds.get(object)) ?? 'wooden';
      return chestRewardLabel(chestNaming, kind, CHEST_TYPES[contents]) ?? undefined;
    },
    people: peopleIndex(peopleTable(content)),
  };
}

/** The kind of chest each closed chest's graphic is, by EditName. */
function chestKindsByGraphic(content: ContentSet): ReadonlyMap<string, ChestKind> {
  const kinds = chestKindByLogicType(content);
  return new Map(
    content.landscapeGfx.flatMap(({ editName, logicType }) => {
      const kind = kinds.get(logicType);
      return editName === undefined || kind === undefined ? [] : [[editName, kind] as const];
    }),
  );
}
