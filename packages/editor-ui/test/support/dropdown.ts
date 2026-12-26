/** Presses `opener`, a dropdown's button, as the author opens its list: a list may set its choices only
 *  as it opens. */
export function openList(opener: Element | null): void {
  if (opener === null || opener.getAttribute('aria-expanded') !== 'false') return;
  opener.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}
