/** How long a row the keyboard lands on from afar stays outlined, in ms (UI.md "Opened rule"). */
const FLASH_MS = 1600;

/** Outlines one row at a time for a moment, so a mouse user sees where a jump, a warning or an undo
 *  put the keyboard. */
export interface Flash {
  show(row: HTMLElement | null): void;
  dispose(): void;
}

export function createFlash(): Flash {
  let lit: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (lit !== null) delete lit.dataset.flash;
    lit = null;
  };
  return {
    show(row) {
      if (row === null) return;
      clear();
      row.dataset.flash = '';
      lit = row;
      timer = setTimeout(clear, FLASH_MS);
    },
    dispose: clear,
  };
}
