import { readFile } from 'node:fs/promises';
import { normalizeAssetPath } from '@open-northland/formats/ini';
import {
  collectSourceFiles,
  readSourceFile,
  resolveSourceFile,
  type SourceFile,
  type SourceRoots,
} from '../roots.js';

/** The on-disk path of `relPath` through the pipeline's one source-path rule ({@link resolveSourceFile});
 *  throws when absent. */
export async function requireSourceFile(roots: SourceRoots, relPath: string): Promise<string> {
  const path = await resolveSourceFile(roots, relPath);
  if (path === undefined) {
    throw new Error(`${relPath} not found under ${roots.data}`);
  }
  return path;
}

/** Reads a source file as shipped, without corrections (`readSourceFile` in `roots.ts` applies them);
 *  throws when absent. */
export async function readShippedSourceFile(roots: SourceRoots, relPath: string): Promise<Uint8Array> {
  return readFile(await requireSourceFile(roots, relPath));
}

/** {@link readShippedSourceFile} through the corrections that name the file, for a rule table a
 *  correction may edit: every stage reading it must see the same records. */
export async function readCorrectedSourceFile(roots: SourceRoots, relPath: string): Promise<Uint8Array> {
  return readSourceFile(roots, await requireSourceFile(roots, relPath));
}

/** A normalized asset reference ({@link normalizeAssetPath}) → the source file that carries it. */
export type SourceAssetIndex = ReadonlyMap<string, SourceFile>;

/** The picture and bob containers the atlas stages look up; nothing else is ever resolved by reference. */
const ATLAS_SOURCE_RE = /\.(bmd|pcx)$/;

/**
 * Indexes every `.bmd`/`.pcx` under the mod root by its normalized reference. The binding extractors
 * lower-case and forward-slash their references while the tree keeps its own spelling, so a direct
 * `join` would miss on a case-sensitive filesystem; this map bridges the two. Read the bytes from
 * `SourceFile.path`; a derived file's own path under `--out` comes from the served layout, not the
 * source spelling of `rel`. Walks the tree in full, so build it once and thread it through.
 */
export async function indexSourceAssets(roots: SourceRoots): Promise<SourceAssetIndex> {
  const index = new Map<string, SourceFile>();
  for (const file of await collectSourceFiles(roots, (rel) => ATLAS_SOURCE_RE.test(rel))) {
    index.set(normalizeAssetPath(file.rel), file);
  }
  return index;
}
