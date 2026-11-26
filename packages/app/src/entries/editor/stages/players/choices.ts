import type { ContentSet } from '@open-northland/data';
import type { BanKind, HeadquartersTest } from '@open-northland/editor/players';
import type { SentenceNames } from '@open-northland/editor/rules';
import { systems } from '@open-northland/sim';
import { compareLabels } from '../../../../i18n/index.js';

/** A content name the stage offers: its slug and its name in the shown language. */
export interface NamedSlug {
  readonly slug: string;
  readonly name: string;
}

/** What the Players stage offers and names from the content, the same on every map. */
export interface PlayerChoices {
  /** The civilizations a player may be, by name. */
  readonly tribes: readonly NamedSlug[];
  /** What a player of `tribe` may be banned from: the professions, buildings and products the tribe
   *  has, each kind by name. A tribe the content lacks has none. */
  bansOf(tribe: string): Readonly<Record<BanKind, readonly NamedSlug[]>>;
  /** The buildings a paper of a player of `tribe` may put up, by name. */
  buildingsOf(tribe: string): readonly NamedSlug[];
  readonly isHeadquarters: HeadquartersTest;
  /** A tribe, profession, building or good as the game names it; undefined for one the content lacks. */
  name(kind: NamedKind, slug: string): string | undefined;
  /** An attitude as the game names it. */
  readonly stance: SentenceNames['stance'];
}

/** The kinds of content name the stage shows. */
export type NamedKind = 'tribe' | 'job' | 'houseType' | 'good';

/** The jobs `jobtypes.ini` gives an animal for its age, which no player learns. */
const ANIMAL_AGES: ReadonlySet<string> = new Set(['baby_animal', 'adult_animal']);
const NO_BANS: Readonly<Record<BanKind, readonly NamedSlug[]>> = { job: [], house: [], good: [] };

interface Typed {
  readonly typeId: number;
  readonly id: string;
}

export function playerChoices(
  content: ContentSet,
  names: Pick<SentenceNames, 'content' | 'stance'>,
): PlayerChoices {
  const compare = compareLabels();
  const named = (kind: NamedKind, rows: readonly Typed[]): NamedSlug[] =>
    rows
      .map((row) => ({ slug: row.id, name: names.content(kind, row.id) }))
      .sort((a, b) => compare(a.name, b.name));
  const produced = new Set(content.buildings.flatMap((building) => building.produces));
  const jobs = content.jobs.filter((job) => !ANIMAL_AGES.has(job.id));
  const goods = content.goods.filter((good) => produced.has(good.typeId));
  const tribes = new Map(content.tribes.map((tribe) => [tribe.id, tribe]));
  const known: Readonly<Record<NamedKind, ReadonlySet<string>>> = {
    tribe: new Set(tribes.keys()),
    job: new Set(content.jobs.map((row) => row.id)),
    houseType: new Set(content.buildings.map((row) => row.id)),
    good: new Set(content.goods.map((row) => row.id)),
  };
  const has = (allowed: readonly number[] | undefined) => (row: Typed) =>
    allowed?.includes(row.typeId) ?? true;

  const bans = new Map<string, Readonly<Record<BanKind, readonly NamedSlug[]>>>();
  const bansOf = (slug: string) => {
    const tribe = tribes.get(slug);
    if (tribe === undefined) return NO_BANS;
    let held = bans.get(slug);
    if (held === undefined) {
      const allowed = tribe.permissions;
      held = {
        job: named('job', jobs.filter(has(allowed?.job))),
        house: named('houseType', content.buildings.filter(has(allowed?.house))),
        good: named('good', goods.filter(has(allowed?.good))),
      };
      bans.set(slug, held);
    }
    return held;
  };

  const headquarters = new Set(
    content.buildings.filter((row) => row.id === systems.HEADQUARTERS_BUILDING_ID).map((row) => row.typeId),
  );
  const headquarterHouses = new Set(
    content.buildingBobs.flatMap(({ editName, level, typeId }) =>
      editName !== undefined && headquarters.has(typeId) ? [`${editName}\u0000${level}`] : [],
    ),
  );
  return {
    tribes: named('tribe', systems.playableTribes(content)),
    bansOf,
    buildingsOf: (slug) => bansOf(slug).house,
    isHeadquarters: (house, level) => headquarterHouses.has(`${house}\u0000${level}`),
    name: (kind, slug) => (known[kind].has(slug) ? names.content(kind, slug) : undefined),
    stance: names.stance,
  };
}
