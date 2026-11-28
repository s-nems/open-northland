// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgeView } from '../../../../src/hud/dom/knowledge/context.js';

/** The names the page shows the game's objects by, and the first load, held until a test lets it go. */
const page = vi.hoisted(() => ({ names: 'editor', release: (): void => undefined }));

vi.mock('../../../../src/hud/dom/knowledge/standalone.js', () => ({
  loadStandaloneKnowledge: async (wanted: () => boolean) => {
    await new Promise<void>((done) => {
      page.release = done;
    });
    if (!wanted()) return null;
    page.names = 'game';
    const view: KnowledgeView = {
      element: document.createElement('div'),
      head: document.createElement('div'),
      open: () => undefined,
      escape: () => false,
      close: () => undefined,
      dispose: () => undefined,
    };
    return {
      view,
      showNames: () => {
        page.names = 'game';
      },
      restoreNames: () => {
        page.names = 'editor';
      },
    };
  },
}));

import { createEditorKnowledge } from '../../../../src/entries/editor/help/knowledge.js';

const settle = (): Promise<void> => new Promise((done) => setTimeout(done));

function mount(closed: () => void = () => undefined) {
  const plane = document.body.appendChild(document.createElement('div'));
  const knowledge = createEditorKnowledge(plane, closed);
  return { plane, knowledge };
}

afterEach(() => {
  document.body.replaceChildren();
  page.names = 'editor';
});

describe('Knowledge over the editor', () => {
  it("leaves the editor's names in place when it closes before its first load ends", async () => {
    const { knowledge } = mount();
    knowledge.open();
    await settle();
    knowledge.shown()?.close();
    page.release();
    await settle();
    expect(page.names).toBe('editor');
  });

  it("shows the game's names while it is open and puts the editor's back as it closes", async () => {
    const { knowledge } = mount();
    knowledge.open();
    await settle();
    page.release();
    await settle();
    expect(page.names).toBe('game');
    knowledge.shown()?.close();
    expect([page.names, knowledge.shown()]).toEqual(['editor', undefined]);
  });

  it('keeps the keys pressed in it from the map behind it, but lets the shell hear its own', () => {
    const { plane, knowledge } = mount();
    knowledge.open();
    const heard: string[] = [];
    const listening = new AbortController();
    window.addEventListener('keydown', (event) => heard.push(event.key), { signal: listening.signal });
    const inside = plane.querySelector('.kn-window') ?? plane;
    for (const key of ['ArrowLeft', 'Escape', 'F1'])
      inside.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const zoom = new KeyboardEvent('keydown', { key: '+', ctrlKey: true, bubbles: true, cancelable: true });
    inside.dispatchEvent(zoom);
    listening.abort();
    expect([heard, zoom.defaultPrevented]).toEqual([['Escape', 'F1'], true]);
  });

  it('tells the shell it closed by its button, by Esc and under the help, and not again once closed', async () => {
    let closings = 0;
    const { plane, knowledge } = mount(() => {
      closings++;
    });
    knowledge.open();
    await settle();
    page.release();
    await settle();
    plane.querySelector<HTMLButtonElement>('.kn-window .on-window__close')?.click();
    expect([closings, knowledge.shown()]).toEqual([1, undefined]);
    knowledge.open();
    await settle();
    knowledge.shown()?.close();
    expect(closings).toBe(2);
    knowledge.open();
    await settle();
    knowledge.close();
    knowledge.close();
    expect(closings).toBe(3);
    knowledge.dispose();
  });
});
