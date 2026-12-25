import { pictureSheetUrl } from '@open-northland/content/atlas-sheet/index';
import { loadAtlasManifest } from '@open-northland/content/bob-atlases';
import { tribeEmblemRows } from '@open-northland/content/building-gfx/emblems';
import { servedAtlasStem } from '@open-northland/content/ir/joins';
import { loadIr } from '@open-northland/content/ir/load';
import type { BuildingBobRow } from '@open-northland/content/ir/rows';
import { CIVILIZATION_TRIBES } from '@open-northland/data';
import { tribeName } from '@open-northland/i18n';
import { element } from '@open-northland/ui/parts/dom';

/** Square edge in device pixels the thumbnail is painted at; the CSS box scales it down. */
const EMBLEM_PX = 128;

/** Each civilization's headquarters sprite as an image URL; a tribe the content cannot draw is absent. */
export type TribeEmblems = ReadonlyMap<number, string>;

let emblems: Promise<TribeEmblems> | null = null;

/** Loaded once per page from the served content. Absent content resolves empty and is retried by the
 *  next caller, like the IR it reads. */
export function loadTribeEmblems(): Promise<TribeEmblems> {
  if (emblems !== null) return emblems;
  const pending = loadIr().then(async (ir) => {
    if (ir === null) {
      emblems = null;
      return new Map<number, string>();
    }
    const all = (ir.tribes ?? []).flatMap((row) =>
      row.kind === 'civilization' && row.typeId !== undefined ? [row.typeId] : [],
    );
    const rows = tribeEmblemRows(ir, [...new Set([...CIVILIZATION_TRIBES, ...all])]);
    const entries = await Promise.all(
      [...rows].map(async ([tribe, row]) => [tribe, await emblemUrl(row).catch(() => null)] as const),
    );
    return new Map(entries.filter((entry): entry is readonly [number, string] => entry[1] !== null));
  });
  emblems = pending;
  return pending;
}

/** The civilization's headquarters thumbnail; its initial stands in until the content draws it. The
 *  name is carried by the surrounding control, so the picture stays out of the accessible name. */
export function tribeEmblem(tribe: number, className: string): HTMLElement {
  const box = element('span', className);
  box.textContent = tribeName(tribe).slice(0, 1);
  box.setAttribute('aria-hidden', 'true');
  void loadTribeEmblems().then((urls) => {
    const url = urls.get(tribe);
    if (url === undefined) return;
    const image = document.createElement('img');
    image.src = url;
    image.alt = '';
    box.replaceChildren(image);
  });
  return box;
}

async function emblemUrl(bob: BuildingBobRow): Promise<string | null> {
  const stem = servedAtlasStem(bob);
  if (stem === undefined) return null;
  const manifest = await loadAtlasManifest(stem);
  const rect = manifest?.frames.find((frame) => frame.bobId === bob.bobId)?.rect;
  if (manifest === null || rect === undefined || rect.width === 0 || rect.height === 0) return null;
  const src = pictureSheetUrl(manifest);
  if (src === null) return null;
  const response = await fetch(src);
  if (!response.ok) return null;
  // The sheet is decoded and the frame cut out off the page thread: drawing from the whole sheet decodes
  // it on the page, a long task for a few thumbnails.
  const frame = await createImageBitmap(await response.blob(), rect.x, rect.y, rect.width, rect.height);
  const canvas = document.createElement('canvas');
  canvas.width = EMBLEM_PX;
  canvas.height = EMBLEM_PX;
  const scale = EMBLEM_PX / Math.max(rect.width, rect.height);
  const width = rect.width * scale;
  const height = rect.height * scale;
  // A canvas kept off the GPU, which the encode reads without waiting on a GPU readback.
  canvas
    .getContext('2d', { willReadFrequently: true })
    ?.drawImage(frame, (EMBLEM_PX - width) / 2, EMBLEM_PX - height, width, height);
  frame.close();
  // The URL lives as long as the page, which loads the emblems once.
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  return blob === null ? null : URL.createObjectURL(blob);
}
