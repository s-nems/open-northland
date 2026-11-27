import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { MapSaver } from '../save/saver.js';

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
