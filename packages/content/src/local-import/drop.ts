import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { pickDesktopMap } from './desktop.js';
import type { LocalMapInput } from './input.js';
import { droppedLocalInput, LocalPickError } from './picker.js';

export interface FileDropOptions {
  /** Whether the target takes files now; dragged files over a target that does not are not shown. */
  readonly enabled: () => boolean;
  /** Whether a drop now is refused, as while an import runs. */
  readonly busy: () => boolean;
  /** Told when dragged files come over the target and when they leave or drop. */
  readonly hovering: (over: boolean) => void;
  /** Takes a drop: `read` gives the dropped file or folder, its folder walk stopped by `signal`. Called
   *  while the drop event lasts, after which the browser protects the dropped entries. */
  readonly receive: (read: (signal: AbortSignal) => Promise<LocalMapInput>) => void;
  /** Ends the watch. */
  readonly signal: AbortSignal;
}

const isFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true;

/**
 * Takes a file or folder dropped on `target`, as the system's picker would give it: in a browser the
 * entries are captured during the drop event, which protects them after it returns; on desktop the
 * shell reads the dropped path. Dragged files never navigate the page away.
 */
export function watchFileDrops(target: HTMLElement, options: FileDropOptions): void {
  let depth = 0;
  const leave = (): void => {
    depth = 0;
    options.hovering(false);
  };
  const listen = (type: 'dragenter' | 'dragover' | 'dragleave' | 'drop', run: (event: DragEvent) => void) =>
    target.addEventListener(
      type,
      (event) => {
        if (isFiles(event)) run(event);
      },
      { signal: options.signal },
    );
  listen('dragenter', (event) => {
    event.preventDefault();
    if (!options.enabled()) return;
    if (++depth === 1) options.hovering(true);
  });
  listen('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer !== null)
      event.dataTransfer.dropEffect = !options.busy() && options.enabled() ? 'copy' : 'none';
  });
  listen('dragleave', () => {
    if (--depth <= 0) leave();
  });
  listen('drop', (event) => {
    event.preventDefault();
    leave();
    if (options.busy() || !options.enabled() || event.dataTransfer === null) return;
    const transfer = event.dataTransfer;
    options.receive((signal) => {
      if (desktopMaps() === null) return droppedLocalInput(transfer, signal);
      const items = Array.from(transfer.items).filter((item) => item.kind === 'file');
      const file = items.length === 1 ? items[0]?.getAsFile() : undefined;
      if (file === undefined || file === null) throw new LocalPickError('one-input');
      return pickDesktopMap(file, signal);
    });
  });
}
