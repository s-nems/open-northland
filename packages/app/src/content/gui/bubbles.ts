import type { JobType } from '@open-northland/data';
import {
  type AtlasFrame,
  type ExperienceStarGfx,
  type ImportMarkerGfx,
  type SettlerBubbleGfx,
  type SettlerBubbleKind,
  STAR_TIERS,
} from '@open-northland/render';
import type { ImportMarkerExemption } from '@open-northland/render/data';
import { isFrankishHeroineSlot } from '../../catalog/jobs.js';
import { loadLayer, MissingAtlasError } from '../ir/load.js';

/** The served stem of the `ls_gui_bubbles` over-head icon sheet: the RGBA preview in the sheet's own
 *  `gui_bubbles` palette, since none of its icons is team-coloured. */
const BUBBLE_ATLAS_STEM = 'ls_gui_bubbles.gui_bubbles';

/** The `ls_gui_bubbles` bob the scripted import marker draws. Original behavior (reading, unconfirmed
 *  against the running original): icon 10 of the sheet, between the stars (6 to 9) and the life bars
 *  (11 to 21). */
const IMPORT_MARKER_FRAME_ID = 10;

/** The `ls_gui_bubbles` bob of the smallest experience star; each larger tier is the bob before it, so
 *  the largest is bob 6. Original behavior (reading, unconfirmed against the running original). */
const SMALLEST_STAR_FRAME_ID = 9;

/** The `ls_gui_bubbles` bob index each bubble kind draws. Source basis: observation, since no readable
 *  ini names the frames. */
const BUBBLE_FRAME_ID: Readonly<Record<SettlerBubbleKind, number>> = {
  child: 2,
  partner: 2,
  sleepy: 0,
  hungry: 4,
  attention: 5,
};

/** Returns `null` when the bubble atlas is absent (a checkout without `content/`), so the renderer draws
 *  no bubbles. */
export async function loadSettlerBubbleGfx(): Promise<SettlerBubbleGfx | null> {
  const layer = await loadIconSheet();
  if (layer === null) return null;
  const child = layer.atlas.frames.get(BUBBLE_FRAME_ID.child);
  const partner = layer.atlas.frames.get(BUBBLE_FRAME_ID.partner);
  const sleepy = layer.atlas.frames.get(BUBBLE_FRAME_ID.sleepy);
  const hungry = layer.atlas.frames.get(BUBBLE_FRAME_ID.hungry);
  const attention = layer.atlas.frames.get(BUBBLE_FRAME_ID.attention);
  if (
    child === undefined ||
    partner === undefined ||
    sleepy === undefined ||
    hungry === undefined ||
    attention === undefined
  ) {
    return null; // a stale atlas missing the frames
  }
  return { source: layer.source, frameByKind: { child, partner, sleepy, hungry, attention } };
}

/** The experience star in each size, smallest first; `null` without the sheet or any of its frames. */
export async function loadExperienceStarGfx(): Promise<ExperienceStarGfx | null> {
  const layer = await loadIconSheet();
  if (layer === null) return null;
  const frameByTier: AtlasFrame[] = [];
  for (let tier = 1; tier <= STAR_TIERS; tier++) {
    const frame = layer.atlas.frames.get(SMALLEST_STAR_FRAME_ID + 1 - tier);
    if (frame === undefined) return null;
    frameByTier.push(frame);
  }
  return { source: layer.source, frameByTier };
}

/** The import marker's icon and who is exempt from it; `null` without the sheet or its frame. */
export async function loadImportMarkerGfx(
  jobs: readonly Pick<JobType, 'typeId' | 'plays'>[],
): Promise<ImportMarkerGfx | null> {
  const layer = await loadIconSheet();
  const frame = layer?.atlas.frames.get(IMPORT_MARKER_FRAME_ID);
  if (layer === null || frame === undefined) return null;
  return { source: layer.source, frame, exempt: importMarkerExemption(jobs) };
}

/** Original behavior (reading, unconfirmed against the running original): no hero wears the import
 *  marker but the Frankish heroine slot, so a hero placed with the bit, as a campaign places its heroes,
 *  shows none. A hero's slot is the job his hero is played as, the job whose person lane plays him. */
export function importMarkerExemption(
  jobs: readonly Pick<JobType, 'typeId' | 'plays'>[],
): ImportMarkerExemption {
  const jobOfHero = new Map<number, number>();
  for (const { typeId, plays } of jobs) if (plays?.hero !== undefined) jobOfHero.set(plays.hero, typeId);
  return (tribe, who) => {
    const job = who.hero === undefined ? undefined : jobOfHero.get(who.hero);
    return job !== undefined && !isFrankishHeroineSlot(tribe, job);
  };
}

async function loadIconSheet(): Promise<Awaited<ReturnType<typeof loadLayer>> | null> {
  try {
    return await loadLayer(BUBBLE_ATLAS_STEM);
  } catch (err) {
    if (err instanceof MissingAtlasError) return null;
    throw err;
  }
}
