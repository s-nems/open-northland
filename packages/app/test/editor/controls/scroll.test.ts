// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { revealWithin } from '../../../src/editor/controls/scroll.js';

/** A box that scrolls `content` px in a view of `view` px, its top `top` px down the page. */
function scroller(view: number, content: number, top: number): HTMLElement {
  const node = document.createElement('div');
  Object.defineProperties(node, {
    clientHeight: { value: view },
    scrollHeight: { value: content },
    offsetHeight: { value: view },
  });
  node.getBoundingClientRect = () => ({ top, bottom: top + view, height: view }) as DOMRect;
  return node;
}

describe('revealing an entry', () => {
  it('scrolls its list the least that shows it, and nothing outside the box it is told', () => {
    const column = scroller(400, 2000, 0);
    const popover = column.appendChild(document.createElement('div'));
    const list = popover.appendChild(scroller(100, 300, 50));
    const entry = list.appendChild(document.createElement('button'));
    // The entry stands 180 to 210 px down the page: 130 px into the list's view of 100.
    entry.getBoundingClientRect = () => ({ top: 180, bottom: 210, height: 30 }) as DOMRect;
    revealWithin(entry, popover);
    expect([list.scrollTop, column.scrollTop]).toEqual([60, 0]);
  });
});
