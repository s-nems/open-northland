import type { LocalMapInput } from './input.js';
import { pickedBytes } from './picked-bytes.js';

/** The file of `input` when it is a campaign's, null for a map's: one button takes both. The archive
 *  readers load with the first picked file. */
export async function campaignFileOf(input: LocalMapInput): Promise<Blob | null> {
  if (input.kind !== 'archive') return null;
  const { file } = input;
  const { ARCHIVE_HEAD_BYTES, detectArchiveFormat } = await import('@open-northland/map-import/map-zip');
  if (detectArchiveFormat(await pickedBytes(file.slice(0, ARCHIVE_HEAD_BYTES))) !== 'zip') return null;
  const { holdsCampaign } = await import('@open-northland/map-import/campaign-zip');
  return (await holdsCampaign(await pickedBytes(file))) ? file : null;
}
