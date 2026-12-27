// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CatalogueTiles,
  createCatalogueTiles,
  type TileGroup,
} from '../../../../src/stages/objects/picker/tiles.js';

/** More entries than a changed list lays out at once and in the frame after. */
const MANY = 300;
/** The frames a list of {@link MANY} is whole in. */
const FRAMES = 20;

const entries = (letter: string, count: number): string[] =>
  Array.from({ length: count }, (_, at) => `${letter}${at}`);

describe('the tiles of the catalogue', () => {
  let frames: (() => void)[] = [];
  let tiles: CatalogueTiles<string>;
  /** Tells the list which tiles came into view or left it. */
  let seen: (changes: readonly { target: Element; isIntersecting: boolean }[]) => void;
  let painted: string[] = [];

  beforeEach(() => {
    frames = [];
    painted = [];
    vi.stubGlobal('requestAnimationFrame', (step: () => void) => frames.push(step));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => undefined;
    });
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(heard: typeof seen) {
          seen = heard;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    Element.prototype.scrollIntoView = () => undefined;
    tiles = createCatalogueTiles<string>(
      'tiles',
      {
        label: (entry) => entry,
        tip: () => '',
        marks: () => [],
        paint: async (entry) => {
          painted.push(entry);
          return true;
        },
      },
      () => undefined,
    );
    document.body.append(tiles.element);
  });
  afterEach(() => {
    tiles.dispose();
    tiles.element.remove();
    vi.unstubAllGlobals();
  });

  const show = (groups: readonly TileGroup<string>[], chosen = ''): void =>
    tiles.show(groups, (entry) => entry === chosen, true, 'none');
  const shown = (): (string | null)[] =>
    [...tiles.element.querySelectorAll('.editor-objects__group:not([hidden]) .editor-objects__label')].map(
      (label) => label.textContent,
    );
  const runFrames = (): void => {
    for (let at = 0; at < FRAMES; at++) for (const step of frames.splice(0)) step();
  };

  it('shows the first tiles of a long list at once and the rest over the next frames, in order', () => {
    const [a, b] = [entries('a', MANY), entries('b', MANY)];
    show(
      [
        { heading: 'A', entries: a },
        { heading: 'B', entries: b },
      ],
      `b${MANY - 1}`,
    );
    const first = shown();
    expect(first.length).toBeLessThan(MANY);
    expect(first).toEqual(a.slice(0, first.length));
    runFrames();
    expect(shown()).toEqual([...a, ...b]);
    expect(tiles.element.querySelector('[aria-selected="true"]')?.textContent).toBe(`b${MANY - 1}`);
  });

  it('keeps every tile in place when the same list shows again', () => {
    const list = [{ heading: null, entries: entries('a', MANY) }];
    show(list);
    runFrames();
    const before = [...tiles.element.querySelectorAll('button')];
    show(list, 'a5');
    expect([...tiles.element.querySelectorAll('button')]).toEqual(before);
    expect(frames).toHaveLength(0);
  });

  it('drops the tiles still to come of a list another replaced', () => {
    show([{ heading: 'A', entries: entries('a', MANY) }]);
    show([{ heading: 'B', entries: ['b0', 'b1'] }]);
    runFrames();
    expect(shown()).toEqual(['b0', 'b1']);
  });

  it('leaves the keyboard on its tile while the groups of the list before join it', () => {
    show([{ heading: 'A', entries: entries('a', 5) }]);
    show([
      { heading: 'B', entries: entries('b', MANY) },
      { heading: 'A', entries: entries('a', 5) },
    ]);
    tiles.focusFirst();
    expect(document.activeElement?.textContent).toBe('b0');
    runFrames();
    expect(shown().at(-1)).toBe('a4');
    expect(document.activeElement?.textContent).toBe('b0');
  });

  it('is whole at once for a key that walks it, End reaching the last tile', () => {
    show([{ heading: null, entries: entries('a', MANY) }]);
    tiles.focusFirst();
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement?.textContent).toBe(`a${MANY - 1}`);
  });

  it('draws the pictures of a view over a few frames, a tile scrolled past after those still in it', () => {
    const list = entries('a', 30);
    show([{ heading: null, entries: list }]);
    const all = [...tiles.element.querySelectorAll('button')];
    seen(all.map((target) => ({ target, isIntersecting: true })));
    const first = painted.length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(list.length);
    // The next tile in turn leaves the view.
    seen(all.slice(first, first + 1).map((target) => ({ target, isIntersecting: false })));
    runFrames();
    expect(painted).toEqual([...list.slice(0, first), ...list.slice(first + 1), list[first]]);
  });
});
