/** Vitest setup for the app suite: parts of a page jsdom lacks, set anew for each file, so none depends on
 *  what an earlier file of its worker put there. A test of the part itself puts its own in place. */
if (typeof document !== 'undefined') {
  // jsdom lays nothing out, so it has no scrolling to do.
  Element.prototype.scrollIntoView = () => {};

  // Approximation: visible means connected with no `display: none` ancestor.
  Element.prototype.checkVisibility = function (this: Element): boolean {
    if (!this.isConnected) return false;
    for (let node: Element | null = this; node !== null; node = node.parentElement) {
      if (getComputedStyle(node).display === 'none') return false;
    }
    return true;
  };

  // A modal dialog opens and closes as the browser's does, without its hold on the page.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };

  // A popover's list stands in the page either way, so there is nothing to show or hide.
  HTMLElement.prototype.showPopover = () => {};
  HTMLElement.prototype.hidePopover = () => {};

  // Fonts that never finish loading: nothing is measured again once they have.
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
}
