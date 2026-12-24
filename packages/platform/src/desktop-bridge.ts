import type { MapPart } from '@open-northland/map-format';
import type { MapVersionEntry, VersionKind } from '@open-northland/map-import/map-versions';
import type { DesktopAccount } from './desktop-account.js';
import type { DesktopFaults } from './desktop-faults.js';

declare global {
  interface Window {
    /** The desktop shell's preload bridge; absent in a browser. */
    readonly desktop?: {
      readonly fullscreen: DesktopFullscreen;
      /** Absent where the shell cannot hold the cursor inside its window. */
      readonly cursorConfine?: DesktopCursorConfine;
      readonly originalGame: DesktopOriginalGame;
      /** Absent in a shell build without the installed-map store. */
      readonly maps?: DesktopMaps;
      /** Absent in a shell build without fault recording. */
      readonly faults?: DesktopFaults;
      /** Absent in a shell build without the editor agent's server. */
      readonly editorAgent?: ShellEditorAgent;
      /** Absent in a shell build without accounts. */
      readonly account?: DesktopAccount;
    };
  }
}

/**
 * The desktop shell's window fullscreen, exposed by its preload. The shell owns the mode and keeps it
 * across documents and launches; a browser document holds only its own.
 */
export interface DesktopFullscreen {
  isActive(): boolean;
  set(active: boolean): Promise<void>;
  /** Returns the unsubscribe call. */
  subscribe(listener: () => void): () => void;
}

/**
 * The desktop shell's hold on the system cursor, exposed by its preload where the shell has one. A
 * browser page cannot keep the cursor inside its window.
 */
export interface DesktopCursorConfine {
  set(mode: 'never' | 'fullscreen' | 'always'): Promise<void>;
}

export interface DesktopOriginalGameStatus {
  /** False for a developer's unpackaged shell, which skips the check. */
  readonly required: boolean;
  readonly verified: boolean;
  readonly label: string | null;
  /** The remembered install folder; a browser never learns one. */
  readonly path: string | null;
}

export interface DesktopOriginalGamePick {
  readonly verified: boolean;
  readonly label: string | null;
  /** The player closed the shell's folder dialog without choosing. */
  readonly cancelled: boolean;
}

/** `window.desktop.originalGame`: the shell's folder dialog runs the rule and records a pass itself. */
export interface DesktopOriginalGame {
  status(): Promise<DesktopOriginalGameStatus>;
  pickFolder(): Promise<DesktopOriginalGamePick>;
}

/** What a tool call answers an AI agent: its text and whether it is a refusal. */
export interface EditorAgentReply {
  readonly text: string;
  readonly isError: boolean;
}

/** Why a server the player switched on holds no port: every port it tried was taken, or it failed. */
export type EditorAgentFailure = 'portsTaken' | 'notStarted';

/** The shell's switch for an agent's server, as `packages/desktop` reports it. */
export interface EditorAgentStatus {
  readonly enabled: boolean;
  /** The port the server listens on; null while it holds none. */
  readonly port: number | null;
  /** The port the player's clients were told; a `port` beside it means the address changed. */
  readonly defaultPort: number;
  readonly failed?: EditorAgentFailure;
}

/** How saving the Claude Desktop extension ended: the file's name, the player's cancel, or a failure. */
export type ClaudeExtensionSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

/** `window.desktop.editorAgent`: the shell's local server an AI agent calls the editor's tools through.
 *  The page serves every call; the shell sends one at a time. */
export interface DesktopEditorAgent {
  serve(handler: (name: string, args: unknown) => Promise<EditorAgentReply>): void;
  status(): Promise<EditorAgentStatus>;
  /** Switches the server on or off, remembered across launches; answers the new status. */
  setEnabled(on: boolean): Promise<EditorAgentStatus>;
  /** Calls `listener` with each new status; the answer stops it. */
  subscribe(listener: (status: EditorAgentStatus) => void): () => void;
  /** Asks the player where to save the extension that connects Claude Desktop, and saves it there. */
  saveClaudeExtension(): Promise<ClaudeExtensionSave>;
  /** Shows the extension this run last saved in the system file manager; false when there is none or
   *  it is gone. The page never learns where it is. */
  revealClaudeExtension(): Promise<boolean>;
}

/** `window.desktop.editorAgent` whole: what the popover uses, and whether this page has a map open in
 *  the editor, which the shell's server runs only for. */
export interface ShellEditorAgent extends DesktopEditorAgent {
  editorOpen(open: boolean): void;
}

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
/** A full disk, a stored map that left the revision a write keeps files from, and an author's map the
 *  system's trash refused, are answers rather than rejections, whose message alone would reach the
 *  page. A refused removal leaves the map in the list for the page to keep in its own bin. */
export type DesktopMapCommit = 'committed' | 'full' | 'changed' | 'notTrashed';

export type DesktopZipUnpack = 'unpacked' | 'changed' | 'full';

/** The shell's versions of the author's maps: zips on disk by map id, never a path to the page. The
 *  shell checks every argument; a full disk is an answer, any other failure a rejection. */
export interface DesktopMapVersions {
  listVersions(mapId: string): Promise<readonly MapVersionEntry[]>;
  putVersion(
    mapId: string,
    kind: VersionKind,
    zip: Uint8Array,
    madeAt: number,
  ): Promise<MapVersionEntry | 'full'>;
  readVersion(mapId: string, name: string): Promise<Uint8Array | null>;
  /** Moves the version into the system's trash or the shell's own trash; `failed` keeps it where it
   *  lay. */
  removeVersion(mapId: string, name: string): Promise<'removed' | 'failed'>;
}

/** The shell's map store: it publishes installed files and metadata together and returns coherent
 *  file snapshots, and keeps the author's versions beside them. */
export interface DesktopMapStore extends DesktopMapVersions {
  readSource(
    entryId: string,
  ): Promise<{ readonly record: unknown; readonly input: DesktopLocalMapInput } | null>;
  readFile(mapId: string, suffix: string): Promise<Uint8Array | null>;
  list(): Promise<readonly unknown[]>;
  readMap(
    mapId: string,
    part?: MapPart,
  ): Promise<{ readonly record: unknown; readonly files: readonly (readonly [string, Uint8Array])[] }>;
  commit(
    drop: readonly string[],
    put: readonly DesktopMapWrite[],
    sources?: DesktopSourceChanges,
  ): Promise<DesktopMapCommit>;
}

/** How the shell's save dialog for a map's file ended: written under the file name the author chose,
 *  closed, or failed with the shell's reason. */
export type DesktopFileSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string };

/** The shell's map store, its native pickers of a local map, and its dialog that saves a map's file. */
export interface DesktopMaps extends DesktopMapStore {
  drop(file: File): Promise<DesktopMapPick>;
  pick(kind: 'archive' | 'folder'): Promise<DesktopMapPick>;
  cancelPick(): Promise<void>;
  /** Asks where to save a map's file, offering `name`, and writes `bytes` there. */
  saveFile(name: string, bytes: Uint8Array): Promise<DesktopFileSave>;
  /** How many folders of the player's files the shell keeps without reading them. */
  unreadableCopies(): Promise<number>;
  /** Opens the shell's folder that holds them in the system's file manager. */
  showUnreadableCopies(): Promise<void>;
  /** Opens the folder of the author's maps in the system's file manager. */
  showFolder(): Promise<void>;
  /** Reads the folder of the author's maps again and answers the maps it serves from a zip and the
   *  entries it cannot use (`mapsFolderListing` reads the answer). */
  scanFolder(): Promise<unknown>;
  /** Unpacks author's map `mapId`, served from a zip, into a folder of its own, the zip kept as one of
   *  its versions: `unpacked`, or `changed` and `full`, which leave the zip where it lay. */
  unpack(mapId: string): Promise<DesktopZipUnpack>;
  /** Tells the shell the editor closed author's map `mapId`, whose folder then takes its title. */
  closed(mapId: string): Promise<void>;
}

export function desktopMaps(): DesktopMaps | null {
  return typeof window === 'undefined' ? null : (window.desktop?.maps ?? null);
}

/** What the page posts to its own window with a port for the shell, whose preload spells it too. */
const MAPS_PORT_MESSAGE = 'open-northland:maps-port';

/**
 * One end of a channel whose other end the shell serves its map store on, for a worker of this
 * page: a worker sees no `window.desktop`. Null in a browser.
 */
export function desktopMapsPort(): MessagePort | null {
  if (desktopMaps() === null) return null;
  const { port1, port2 } = new MessageChannel();
  window.postMessage(MAPS_PORT_MESSAGE, window.location.origin, [port2]);
  return port1;
}

type MapStoreCall = keyof DesktopMapStore;

/**
 * The shell's map store over `port`, as the shell serves it there: each call is posted as
 * `{ id, call, args }` and settles with the answer of the same `id`, a refused call rejecting with
 * the shell's message.
 */
export function desktopMapStoreOver(port: MessagePort): DesktopMapStore {
  let next = 0;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  port.onmessage = (event: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
    const { id, value, error } = event.data;
    const asked = pending.get(id);
    pending.delete(id);
    if (error === undefined) asked?.resolve(value);
    else asked?.reject(new Error(error));
  };
  const ask = <Call extends MapStoreCall>(
    call: Call,
    ...args: Parameters<DesktopMapStore[Call]>
  ): ReturnType<DesktopMapStore[Call]> => {
    const id = next++;
    const answer = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    port.postMessage({ id, call, args });
    return answer as ReturnType<DesktopMapStore[Call]>;
  };
  return {
    readSource: (entryId) => ask('readSource', entryId),
    readFile: (mapId, suffix) => ask('readFile', mapId, suffix),
    list: () => ask('list'),
    readMap: (mapId, part) => ask('readMap', mapId, part),
    commit: (drop, put, sources) => ask('commit', drop, put, sources),
    listVersions: (mapId) => ask('listVersions', mapId),
    putVersion: (mapId, kind, zip, madeAt) => ask('putVersion', mapId, kind, zip, madeAt),
    readVersion: (mapId, name) => ask('readVersion', mapId, name),
    removeVersion: (mapId, name) => ask('removeVersion', mapId, name),
  };
}
