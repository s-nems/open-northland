// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BookReading, createBookWindow } from '../../../../src/hud/dom/mission-book/book-window.js';

const brief: BookReading = { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 };

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Where the book stands on a plane of `width` by `height` design px that it may fill whole. */
function placedOn(width: number, height: number): string | undefined {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
  const plane = document.createElement('div');
  document.body.append(plane);
  const book = createBookWindow({
    plane,
    area: (size) => ({ left: 0, top: 0, right: size.width, bottom: size.height }),
    chapters: () => [null],
    page: () => ({ title: '', blocks: [], lang: null }),
    goals: () => [],
    infoRows: () => [],
    missionName: '',
    history: null,
    missionHuman: () => null,
    pictureUrl: () => null,
    onShowOnMap: () => undefined,
    onCallback: () => undefined,
    voice: null,
    takeGoalMarks: () => new Map(),
    onDismiss: () => undefined,
    cue: () => undefined,
  });
  book.open({ reading: brief, arrival: false, paused: false });
  return plane.querySelector<HTMLElement>('.on-book')?.style.transform;
}

describe('the book window`s place', () => {
  it('shrinks whole to the area it is given and centres there, never past its own size', () => {
    // A zero offset reads back without its axis.
    expect(placedOn(595, 310)).toBe('translate(50px) scale(0.5)');
    expect(placedOn(2000, 1000)).toBe('translate(505px, 190px) scale(1)');
  });
});
