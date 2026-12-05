import type { FogMode } from '../components/rules.js';
import type { CommandEnvelope } from '../core/commands/index.js';
import type { SavedCommand } from '../core/continuation.js';
import type { NameCursor } from '../core/personal-names.js';

export type { SavedCommand } from '../core/continuation.js';

/** Discriminates a save payload from any other JSON document. */
export const SAVE_KIND = 'open-northland-save';

/** Single monotonic version of the whole persisted layout; any layout change bumps it. A reader accepts
 *  exactly this version and rejects any other, never migrating. */
export const SAVE_FORMAT_VERSION = 227;

/** The single key wrapping a serialized `Map`'s entry pairs; reserved, so a plain record carrying it
 *  is rejected at export. */
export const SAVE_MAP_KEY = '$map';

/** The identity block a reader classifies compatibility from before touching sections; the full
 *  format contract lives in docs/DATA-FORMAT.md. */
export interface SaveGameHeader {
  readonly kind: typeof SAVE_KIND;
  readonly formatVersion: number;
  /** Content identity: the IR schema version the run was built on. */
  readonly irVersion: number;
  readonly contentFingerprint: string | null;
  /** Identity of the resolved programs, including definitions whose state has not initialized yet. */
  readonly missionScriptFingerprint: string | null;
  readonly mapAiScriptFingerprint: string | null;
  readonly mapModulesFingerprint: string | null;
  /** Unix milliseconds supplied by the caller, or null when no creation time was recorded. */
  readonly savedAt: number | null;
  /** Provenance of the decoded map the run loaded, or null for scenes and mapless sims. */
  readonly mapId: string | null;
  /** The sub-map of that map the run loaded, opaque to the sim like `mapId`; null for its main map
   *  and for a run with no map. */
  readonly subMapId: string | null;
  /** The caller's fingerprint of the map documents the run was built from, opaque to the sim like
   *  `mapId`; a restore onto other documents is refused. Null when the caller records none. */
  readonly mapRulesFingerprint: string | null;
  readonly mapFingerprint: string | null;
  /** Caller-recorded relaunch token, opaque to the sim like `mapId`; the app stores the entry URL
   *  search that reboots the session. Null when the caller records none. */
  readonly entry: string | null;
  /** Caller-owned session metadata, validated by its owner; null when the caller records no session. */
  readonly session: unknown;
  /** Caller-owned state of the saving client's view, validated by its owner; null when none was
   *  recorded. Never part of simulated state. */
  readonly view: unknown;
  /** World seed: reconstructs the personal-name decks. The gameplay stream position is in `rng`. */
  readonly seed: number;
  readonly tick: number;
}

/** Entity allocation: ids are never recycled, so the counter plus the alive list is complete. */
export interface EntitiesSection {
  readonly id: 'entities';
  readonly nextId: number;
  readonly alive: readonly number[];
}

/**
 * One component store. `entries` keeps per-store insertion order (the query iteration contract), and
 * the sections appear in first-registration order (the order `hashSimState` consumes).
 */
export interface ComponentSection {
  readonly id: 'component';
  readonly name: string;
  readonly entries: ReadonlyArray<readonly [number, unknown]>;
}

export interface NamesSection {
  readonly id: 'names';
  readonly cursors: readonly NameCursor[];
}

export interface RngSection {
  readonly id: 'rng';
  /** The whole mulberry32 state; continuing the stream needs no draw counter. */
  readonly state: number;
}

/**
 * Fog beyond the components: the shared-vision groups, the masks and the two cadence fields that
 * survive tick boundaries. The may-hold-VISIBLE boxes are derived bookkeeping and stay out.
 */
export interface FogSection {
  readonly id: 'fog';
  readonly activeMode: FogMode;
  readonly lastRebuildTick: number;
  /** Each group of players sharing one mask, its members ascending, ascending by first member; a
   *  player listed nowhere keeps a mask of its own. */
  readonly sharedVision: ReadonlyArray<readonly number[]>;
  /** `[group, mask]` ascending by group, a group being its lowest member; a mask is one digit per cell,
   *  row-major: a FOG_STATE or the script-revealed byte 3. */
  readonly masks: ReadonlyArray<readonly [number, string]>;
}

export interface CommandsSection {
  readonly id: 'commands';
  readonly nextSequence: number;
  /** Enqueued but not yet applied envelopes, in enqueue order. */
  readonly pending: readonly CommandEnvelope[];
  /** Accepted future input retained independently of any live transport. */
  readonly continuation: readonly SavedCommand[];
}

/** A reader treats an unknown section id as fatal. */
export type SaveGameSection =
  | EntitiesSection
  | ComponentSection
  | NamesSection
  | RngSection
  | FogSection
  | CommandsSection;

/** A complete run state at one tick boundary, as canonical plain data (see `exportSaveGame`). */
export interface SaveGame {
  readonly header: SaveGameHeader;
  readonly sections: readonly SaveGameSection[];
  /** Caller-owned text of the saving client's presentation (the app keeps the viewer's fog memory
   *  there), outside the header so a save list never reads it; null when none was recorded. Never part
   *  of simulated state. */
  readonly presentation: string | null;
  readonly parent?: SaveGame;
}

/** UTF-16 units a save's {@link SaveGame.presentation} may hold. */
export const MAX_PRESENTATION_TEXT = 32 * 1024 * 1024;
