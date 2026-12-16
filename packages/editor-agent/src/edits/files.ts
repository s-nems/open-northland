import { type AssetKind, assetKindOf } from '@open-northland/map-format';
import { nearestWords } from '../words/index.js';
import type { Batch } from './batch.js';
import { type JsonPath, type Problem, problem } from './problems.js';

/** Why `id` is not a file of the map of `kind`, with the nearest ones by id or label: a page block's
 *  picture, film or recording, a line's film or recording. apply_edits adds no file. */
export function fileProblem(id: string, kind: AssetKind, path: JsonPath, batch: Batch): Problem | null {
  const fitting = batch.map.meta.assets.filter((asset) => assetKindOf(asset.type) === kind);
  if (fitting.some((asset) => asset.id === id)) return null;
  const named = fitting.map((asset) =>
    asset.label === undefined ? asset.id : `${asset.id} ${JSON.stringify(asset.label)}`,
  );
  const hint =
    named.length === 0
      ? `The map has no ${kind} file, and apply_edits adds none: the author adds files in the editor.`
      : `Nearest ${kind} files: ${nearestWords(id, named).join(', ')}; find_things kinds ["file"] lists them.`;
  return problem(path, 'unknownId', `got "${id}". ${hint}`);
}
