import { BUILDING_KIND, type ContentSet, jobCanPray } from '@open-northland/data';
import { systems } from '@open-northland/sim';

/** What the notices read of the content, by type id. */
export interface NoticeContent {
  /** The jobs that suffer without prayer and can pray. */
  readonly prayerNeeds: ReadonlySet<number>;
  /** The buildings that make something, whose standstill a note says. */
  readonly workshopTypes: readonly number[];
  /** A vehicle's build site, which an unlock note lists as a vehicle. */
  readonly isVehicleSite: (typeId: number) => boolean;
}

export function noticeContentOf(content: ContentSet): NoticeContent {
  const vehicleSites = new Set(
    content.buildings.filter((b) => b.kind === BUILDING_KIND.vehicle).map((b) => b.typeId),
  );
  return {
    prayerNeeds: new Set(
      content.jobs
        .filter(
          (job) => systems.jobNeedsReligion(content, job.typeId) && jobCanPray(content.jobs, job.typeId),
        )
        .map((job) => job.typeId),
    ),
    workshopTypes: content.buildings.filter((b) => b.recipes.length > 0).map((b) => b.typeId),
    isVehicleSite: (typeId) => vehicleSites.has(typeId),
  };
}
