import { RESIDUAL_SECTION } from '@open-northland/editor/objects';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { openResizeDialog, type ResizeDialogDeps } from '../../stages/terrain/resize-dialog.js';
import type { EditorShellDeps } from '../index.js';

export interface MapResizeDeps extends Omit<ResizeDialogDeps, 'sectionOf' | 'scale' | 'closed'> {
  /** The Obiekty catalogue, which gives each landscape kind its section. */
  readonly catalogue: EditorShellDeps['objects']['catalogue'];
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: () => number;
  readonly camera: Pick<CameraController, 'setSuspended'>;
  /** Closes what stands over the map, before the dialog opens. */
  readonly clear: () => void;
}

/** „Zmień rozmiar mapy”, one at a time, the map held still under it. */
export interface MapResize {
  open(): void;
  close(): void;
}

export function createMapResize(deps: MapResizeDeps): MapResize {
  /** „Zmień rozmiar mapy”, while it is open. */
  let resizing: { close(): void } | null = null;
  /** The section the Obiekty catalogue gives each landscape kind, by its name. */
  const sections = new Map(
    deps.catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.kind.section] as const] : [],
    ),
  );
  return {
    open() {
      if (resizing !== null) return;
      deps.clear();
      // The pointer rests by the screen's edge, on the size it pressed: the map holds still under the dialog.
      deps.camera.setSuspended(true);
      resizing = openResizeDialog({
        words: deps.words,
        model: deps.model,
        scope: deps.scope,
        history: deps.history,
        rules: deps.rules,
        sectionOf: (name) => sections.get(name) ?? RESIDUAL_SECTION,
        isHeadquarters: deps.isHeadquarters,
        scale: deps.scale(),
        toast: deps.toast,
        closed: () => {
          resizing = null;
          deps.camera.setSuspended(false);
        },
      });
    },
    close: () => resizing?.close(),
  };
}
