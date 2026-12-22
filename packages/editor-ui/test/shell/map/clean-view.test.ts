// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createCleanView } from '../../../src/shell/map/clean-view.js';

const lifetime = new AbortController();
afterEach(() => document.body.replaceChildren());

function cleanView() {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const done: string[] = [];
  const view = createCleanView(
    {
      canvas,
      setClean: (clean) => done.push(clean ? 'clean' : 'chrome'),
      holdTools: (held) => done.push(held ? 'tools held' : 'tools back'),
      showAids: (shown) => done.push(shown ? 'aids' : 'no aids'),
    },
    lifetime.signal,
  );
  const tool: string[] = [];
  for (const type of ['pointerdown', 'pointerup', 'click', 'contextmenu'] as const)
    canvas.addEventListener(type, () => tool.push(type));
  const press = (type: string, init: PointerEventInit = {}): boolean => {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, ...init });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { canvas, view, done, tool, press };
}

describe('the clean view', () => {
  it('lets no press of the map reach a tool, a release of a press begun before it excepted', () => {
    const { view, tool, press } = cleanView();
    press('pointerdown', { pointerId: 2 });
    view.toggle();
    press('pointerdown');
    press('click');
    expect(press('contextmenu')).toBe(true);
    press('pointerup', { pointerId: 2 });
    view.toggle();
    // The press begun in the clean view keeps its release from the tools after it ends.
    press('pointerup');
    press('pointerdown');
    expect(tool).toEqual(['pointerdown', 'pointerup', 'pointerdown']);
  });

  it('gives the keyboard back to its control once the control shows again', () => {
    const { view, done } = cleanView();
    const control = document.body.appendChild(document.createElement('button'));
    control.focus();
    view.toggle();
    expect(document.activeElement).toBe(document.body);
    control.addEventListener('focus', () => done.push('keyboard'));
    done.length = 0;
    view.toggle();
    expect(done).toEqual(['tools back', 'aids', 'chrome', 'keyboard']);
  });
});
