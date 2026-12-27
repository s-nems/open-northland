/** Why an import produced no map: the caller maps each kind to its own answer. */
export type MapImportFailure = 'no-map' | 'decode-failed' | 'unsupported-archive' | 'too-large';

/** A typed import failure; `message` names the file and, for `decode-failed`, the decoder's reason. */
export class MapImportError extends Error {
  constructor(
    readonly kind: MapImportFailure,
    message: string,
  ) {
    super(message);
    this.name = 'MapImportError';
  }
}

/** Why a kept archive entry is not read: its body is encrypted, packed by a method the reader lacks, or
 *  a link to another path. */
export type ArchiveEntryProblem = 'encrypted' | 'compression' | 'link';

/** A kept entry its reader does not read, which makes the whole archive unsupported. */
export class ArchiveEntryRefused extends MapImportError {
  constructor(
    entry: string,
    readonly problem: ArchiveEntryProblem,
  ) {
    super('unsupported-archive', `${entry} is not read (${problem})`);
    this.name = 'ArchiveEntryRefused';
  }
}

/** A thrown value's message, whatever was thrown. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
