export type DesktopLocalMapInput =
  | { readonly kind: 'archive'; readonly name: string; readonly bytes: Uint8Array }
  | {
      readonly kind: 'folder';
      readonly name: string;
      readonly files: readonly { readonly path: string; readonly bytes: Uint8Array }[];
    };
export type DesktopMapPick =
  | { readonly kind: 'picked'; readonly input: DesktopLocalMapInput }
  | { readonly kind: 'cancelled' }
  | {
      readonly kind: 'failed';
      readonly failure: 'too-large' | 'unsupported-archive' | 'read-failed';
      readonly message: string;
    };
export interface DesktopSourceChanges {
  readonly drop: readonly string[];
  readonly put?: { readonly record: unknown; readonly input: DesktopLocalMapInput };
  readonly expected?: unknown;
}
/** One map's files to publish; `keep` names the files the stored map keeps from its live generation,
 *  which must be at `revision`. */
export interface DesktopMapWrite {
  readonly record: unknown;
  readonly files: readonly (readonly [string, Uint8Array])[];
  readonly keep?: { readonly revision: string; readonly suffixes: readonly string[] };
}
/** A full disk, and a stored map that left the revision a write keeps files from, are answers rather
 *  than rejections, whose message alone would reach the page. */
export type DesktopMapCommit = 'committed' | 'full' | 'changed';

/** The shell publishes installed files and metadata together and returns coherent file snapshots. */
export interface DesktopMaps {
  drop(file: File): Promise<DesktopMapPick>;
  pick(kind: 'archive' | 'folder'): Promise<DesktopMapPick>;
  cancelPick(): Promise<void>;
  readSource(
    entryId: string,
  ): Promise<{ readonly record: unknown; readonly input: DesktopLocalMapInput } | null>;
  readFile(mapId: string, suffix: string): Promise<Uint8Array | null>;
  list(): Promise<readonly unknown[]>;
  readMap(
    mapId: string,
  ): Promise<{ readonly record: unknown; readonly files: readonly (readonly [string, Uint8Array])[] }>;
  commit(
    drop: readonly string[],
    put: readonly DesktopMapWrite[],
    sources?: DesktopSourceChanges,
  ): Promise<DesktopMapCommit>;
}

export function desktopMaps(): DesktopMaps | null {
  return typeof window === 'undefined' ? null : (window.desktop?.maps ?? null);
}
