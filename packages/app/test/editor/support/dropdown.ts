/** Presses `opener`, a dropdown's button, as the author opens its list: a list may set its choices only
 *  as it opens. jsdom has no popovers, so the press stands one in for the moment. */
export function openList(opener: Element | null): void {
  if (opener === null || opener.getAttribute('aria-expanded') !== 'false') return;
  const popovers = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover'>>;
  const missing = popovers.showPopover === undefined;
  if (missing) popovers.showPopover = () => {};
  opener.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  if (missing) delete popovers.showPopover;
}
