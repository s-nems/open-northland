/**
 * The callbacks whose marker the shown spread shows, in reading order: inside a page window, in its
 * visible column. Each page window holds the whole flow, so a callback is reported once per window it
 * shows in. Reads the layout: it runs on a layout change, never per frame.
 */
export function shownCallbacks(spread: HTMLElement): number[] {
  const shown: number[] = [];
  for (const marker of spread.querySelectorAll<HTMLElement>('.on-book__callback')) {
    const win = marker.closest<HTMLElement>('.on-book__window');
    if (win === null || win.classList.contains('on-book__window--blank')) continue;
    const at = marker.getBoundingClientRect();
    const box = win.getBoundingClientRect();
    const inColumn = at.left < box.right && at.right > box.left;
    const onPage = at.top >= box.top && at.top <= box.bottom;
    if (inColumn && onPage) shown.push(Number(marker.dataset.callback));
  }
  return shown;
}
