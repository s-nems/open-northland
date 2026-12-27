import { createExtractorFromData, type FailReason, UnrarError } from 'node-unrar-js';
import { type ArchiveEntryProblem, ArchiveEntryRefused, errorMessage, MapImportError } from '../errors.js';
import type { TreeBuilder } from '../tree.js';
import type { ArchiveEntry, KeepEntry } from './entries.js';

/** The decoder's failures that say how an entry is packed rather than that the archive is broken. */
const ENTRY_PROBLEMS: { readonly [Reason in FailReason]?: ArchiveEntryProblem } = {
  ERAR_MISSING_PASSWORD: 'encrypted',
  ERAR_BAD_PASSWORD: 'encrypted',
  ERAR_UNKNOWN_FORMAT: 'compression',
};

/**
 * Unpacks the kept entries of a RAR4 or RAR5 archive with the unrar wasm build, whose binary the caller
 * supplies so the package never reads it from disk. Every kept entry's declared size is reserved from
 * the header list before anything is extracted, and in a solid archive every other entry's too, since
 * the decoder unpacks each entry before a kept one to reach it. One part of a split archive, a
 * passworded kept entry, encrypted headers, an entry whose extracted size differs from its declared one
 * or an archive unrar cannot read are `unsupported-archive`.
 */
export async function unpackRar(
  bytes: Uint8Array,
  builder: TreeBuilder,
  keep: KeepEntry,
  wasmBinary: ArrayBuffer,
): Promise<ArchiveEntry[]> {
  try {
    // `data` must be an ArrayBuffer of exactly the archive, never a view's whole backing buffer.
    const extractor = await createExtractorFromData({ wasmBinary, data: bytes.slice().buffer });
    const { arcHeader, fileHeaders } = extractor.getFileList();
    if (arcHeader.flags.headerEncrypted) throw new ArchiveEntryRefused('rar: the file list', 'encrypted');
    // The listing leaves out an entry that began in an earlier part, so a part never reads as whole.
    if (arcHeader.flags.volume) throw new Error('one part of a split archive');
    const declared = new Map<string, number>();
    for (const header of fileHeaders) {
      builder.list();
      if (header.flags.directory) continue;
      if (!keep(header.name, header.unpSize)) {
        if (arcHeader.flags.solid) builder.reserve(header.name, header.unpSize);
        continue;
      }
      if (header.flags.encrypted) throw new ArchiveEntryRefused(`rar: ${header.name}`, 'encrypted');
      builder.reserve(header.name, header.unpSize);
      declared.set(header.name, header.unpSize);
    }
    if (declared.size === 0) return [];
    const entries: ArchiveEntry[] = [];
    for (const { fileHeader, extraction } of extractor.extract({ files: [...declared.keys()] }).files) {
      if (extraction === undefined) continue;
      const size = declared.get(fileHeader.name);
      if (extraction.length !== size) {
        throw new MapImportError(
          'unsupported-archive',
          `rar: ${fileHeader.name} declares ${size} bytes but holds ${extraction.length}`,
        );
      }
      entries.push({ path: fileHeader.name, bytes: extraction });
    }
    // The decoder stops after as many names as it was asked for, and a folder named as a file is one.
    if (entries.length < declared.size) throw new Error('a file shares its name with another entry');
    return entries;
  } catch (err) {
    if (err instanceof MapImportError) throw err;
    const problem = err instanceof UnrarError ? ENTRY_PROBLEMS[err.reason] : undefined;
    if (problem !== undefined) throw new ArchiveEntryRefused('rar: the archive', problem);
    throw new MapImportError('unsupported-archive', `rar: ${errorMessage(err)}`);
  }
}
