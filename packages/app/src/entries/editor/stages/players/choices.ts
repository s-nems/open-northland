import type { ContentSet } from '@open-northland/data';
import type { BanKind, HeadquartersTest } from '@open-northland/editor/players';
import type { SentenceNames } from '@open-northland/editor/rules';
import { systems } from '@open-northland/sim';
import { PROFESSIONS } from '../../../../catalog/professions.js';
import { compareLabels } from '../../../../i18n/index.js';

/** A content name the stage offers: its slug and its name in the shown language, with the slug as a
 *  detail where another record of the list has the same name. */
export interface NamedSlug {
  readonly slug: string;
  readonly name: string;
  readonly detail?: string;
}

/** What the Players stage offers and names from the content, the same on every map. */
export interface PlayerChoices {
  /** The civilizations a player may be, by name. */
  readonly tribes: readonly NamedSlug[];
  /** What a ban of a player of `tribe` can act on, each kind by name: the trades a settler takes up, the
   *  buildings and the goods made or gathered, of those the tribe has. A tribe the content lacks has none. */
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
  const named = (kind: NamedKind, rows: readonly Typed[]): NamedSlug[] => {
    const listed = rows.map((row) => ({ slug: row.id, name: names.content(kind, row.id) }));
    const counts = new Map<string, number>();
    for (const { name } of listed) counts.set(name, (counts.get(name) ?? 0) + 1);
    return listed
      .map((row) => ((counts.get(row.name) ?? 0) > 1 ? { ...row, detail: row.slug } : row))
      .sort((a, b) => compare(a.name, b.name) || compare(a.slug, b.slug));
  };
  // A job ban stops a settler taking up the trade: the roster's trades, a workplace's or a tribe's
  // trades and the soldier classes. Life stages, heroes, animals and vehicles take up none.
  const trades = new Set([
    ...PROFESSIONS.map((profession) => profession.jobType),
    ...content.buildings.flatMap((building) => building.workers.map((worker) => worker.jobType)),
    ...content.tribes.flatMap((tribe) =>
      tribe.jobEnables.flatMap((edge) => (edge.kind === 'job' ? [edge.targetId] : [])),
    ),
  ]);
  const jobs = content.jobs.filter(
    (job) => trades.has(job.typeId) || systems.isSoldierJob(content, job.typeId),
  );
  // A good ban stops a house making it and a settler gathering it.
  const made = new Set([
    ...content.buildings.flatMap((building) => building.produces),
    ...content.gatheringPipeline.map((gathered) => gathered.goodType),
  ]);
  const goods = content.goods.filter((good) => made.has(good.typeId));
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
