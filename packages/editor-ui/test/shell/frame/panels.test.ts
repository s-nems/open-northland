// @vitest-environment jsdom

import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createStagePanels } from '../../../src/shell/frame/panels.js';

/** The popover methods a test stands in, which jsdom lacks. */
const popovers = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;

afterEach(() => {
  delete popovers.showPopover;
  delete popovers.hidePopover;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** jsdom has no popovers: open ones are kept here, the toggle events coming at once. */
function standInPopovers(): void {
  const open = new WeakSet<Element>();
  const toggled = (target: HTMLElement, newState: string): void => {
    target.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
  };
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':popover-open' ? open.has(this) : matches.call(this, selector);
  });
  popovers.showPopover = function (this: HTMLElement) {
    open.add(this);
    toggled(this, 'open');
  };
  popovers.hidePopover = function (this: HTMLElement) {
    open.delete(this);
    toggled(this, 'closed');
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
}

describe('the stage panels', () => {
  it('close an open list of the stage they hide, which keeps its size out of sight', async () => {
    standInPopovers();
    const words = await loadEditorMessages('pol');
    const list = dropdownControl({
      label: 'list',
      className: 'on-res-select',
      entries: [{ id: 'a', label: 'a' }],
      active: 'a',
      onPick: () => {},
    });
    const body = document.createElement('div');
    body.append(list.root);
    const other = () => ({ body: document.createElement('div') });
    const panels = createStagePanels(words, {
      terrain: other(),
      objects: { body },
      players: other(),
      rules: other(),
      texts: other(),
      check: other(),
      peoples: other(),
      items: other(),
      converter: other(),
      balance: other(),
    });
    document.body.append(panels.element);
    panels.show('objects');
    list.button.click();
    expect(list.button.getAttribute('aria-expanded')).toBe('true');
    panels.show('terrain');
    expect(list.button.getAttribute('aria-expanded')).toBe('false');
  });
});
