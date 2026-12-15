// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createSelectPanel } from '../../../../../src/editor/stages/objects/select/panel.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

describe('the select panel', () => {
  it('scrolls back to its top only what the author scrolled since the last selection', async () => {
    const words = await loadEditorMessages('eng');
    const view = document.createElement('div');
    const [scrolled, still] = [0, 1].map(() => {
      const part = view.appendChild(document.createElement('div'));
      part.className = 'editor-inspector__scroll';
      return part;
    });
    if (scrolled === undefined || still === undefined) throw new Error('no scrolled parts');
    const panel = createSelectPanel({
      words: words.objects,
      shell: words.shell,
      present: new Set(),
      views: [view],
      filter: () => {},
      actions: { copy: () => {}, paste: () => {}, remove: () => {}, deselect: () => {} },
    });
    document.body.append(panel.element);
    const writes: string[] = [];
    for (const [name, part] of [
      ['scrolled', scrolled],
      ['still', still],
    ] as const) {
      let top = 0;
      Object.defineProperty(part, 'scrollTop', {
        get: () => top,
        set: (value: number) => {
          writes.push(name);
          top = value;
        },
      });
    }
    scrolled.scrollTop = 40;
    scrolled.dispatchEvent(new Event('scroll'));
    writes.length = 0;
    panel.rewind();
    expect(scrolled.scrollTop).toBe(0);
    expect(writes).toEqual(['scrolled']);
    // The rewind's own scroll event, and nothing scrolled since: the next selection writes no offset.
    scrolled.dispatchEvent(new Event('scroll'));
    panel.rewind();
    expect(writes).toEqual(['scrolled']);
    panel.element.remove();
  });
});
