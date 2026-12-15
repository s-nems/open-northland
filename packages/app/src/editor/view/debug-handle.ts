import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { MapSaver } from '../save/saver.js';
import type { SettleTiming } from './settle-timings.js';

/** The machine-readable seam of the open editor: what a probe edits the map through and waits on. */
export interface EditorDebug {
  readonly model: MapModel;
  /** The view's history, whose every edit end settles the view. */
  readonly history: History;
  /** The saves of the open map. */
  readonly saver: MapSaver;
  /** Resolves once the view draws everything told so far, the rebuilt world included, and the map's
   *  check has read the map as it stands. */
  readonly idle: () => Promise<void>;
  /** Resolves once the view draws everything told so far but what only a rebuilt world brings. */
  readonly drawn: () => Promise<void>;
  /** The units the view draws on node `(hx, hy)` now: as entities of the world it draws, and held as a
   *  ghost or a mark until a world has them. */
  readonly unitsAt: (hx: number, hy: number) => UnitsDrawnAt;
  /** The page point node `(hx, hy)` is drawn at now, lifted by its ground; null before a view shows. */
  readonly clientAt: (hx: number, hy: number) => { readonly x: number; readonly y: number } | null;
  /** The newest worlds built and checks answered, with where their time went. */
  readonly settleTimings: () => readonly SettleTiming[];
}

/** How many units the view draws on one node, by how it draws them. */
export interface UnitsDrawnAt {
  readonly entities: number;
  readonly held: number;
}

declare global {
  interface Window {
    __opennorthlandEditor?: EditorDebug;
  }
}

/** Expose `debug` on the window until `remove`. */
export function installEditorDebugHandle(debug: EditorDebug): { remove(): void } {
  window.__opennorthlandEditor = debug;
  return {
    remove() {
      if (window.__opennorthlandEditor === debug) delete window.__opennorthlandEditor;
    },
  };
}
