// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStagePanels } from '../../../../src/editor/shell/frame/panels.js';
import { dropdownControl } from '../../../../src/hud/dom/parts/dropdown.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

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
    });
    document.body.append(panels.element);
    panels.show('objects');
    list.button.click();
    expect(list.button.getAttribute('aria-expanded')).toBe('true');
    panels.show('terrain');
    expect(list.button.getAttribute('aria-expanded')).toBe('false');
  });

  it("hand the keyboard to the open stage's first control a Tab reaches", async () => {
    const words = await loadEditorMessages('pol');
    const body = document.createElement('div');
    body.innerHTML =
      '<p hidden><button>hidden</button></p><button disabled>off</button><button tabindex="-1">walked</button><button id="first">first</button>';
    const other = () => ({ body: document.createElement('div') });
    const panels = createStagePanels(words, {
      terrain: { body },
      objects: other(),
      players: other(),
      rules: other(),
      texts: other(),
      check: other(),
    });
    document.body.append(panels.element);
    panels.show('terrain');
    panels.focusFirst('terrain');
    expect(document.activeElement?.id).toBe('first');
  });
});
