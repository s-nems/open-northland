// @vitest-environment jsdom

import type { HypertextBlock } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissionPage } from '../../../../src/game/map/mission-brief.js';
import { type BookReading, createBookWindow } from '../../../../src/hud/dom/mission-book/book-window.js';
import { messages } from '../../../../src/i18n/index.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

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

/** The book open on a plane it may fill whole, showing `page` as its one chapter. */
function mount(page: MissionPage = { title: '', blocks: [], lang: null }): HTMLElement {
  const plane = document.createElement('div');
  document.body.append(plane);
  const book = createBookWindow({
    plane,
    camera: STILL_CAMERA,
    area: (size) => ({ left: 0, top: 0, right: size.width, bottom: size.height }),
    chapters: () => [null],
    page: () => page,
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
  return plane;
}

/** Where the book stands on a plane of `width` by `height` design px that it may fill whole. */
function placedOn(width: number, height: number): string | undefined {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
  return mount().querySelector<HTMLElement>('.on-book')?.style.transform;
}

describe('the book window`s place', () => {
  it('shrinks whole to the area it is given and centres there, never past its own size', () => {
    // A zero offset reads back without its axis.
    expect(placedOn(595, 310)).toBe('translate(50px) scale(0.5)');
    expect(placedOn(2000, 1000)).toBe('translate(505px, 190px) scale(1)');
  });
});

describe('the book window`s page', () => {
  it('says the map has no briefing only over its fallback text, never over a page a script shows', () => {
    const noBriefing = messages().hud.missionBook.noBriefing;
    const title: HypertextBlock = { kind: 'text', style: 'title', text: 'Plan' };
    expect(mount({ title: '', blocks: [title], lang: 'pol' }).textContent).not.toContain(noBriefing);
    expect(mount({ title: 'Wyspa', blocks: [], lang: null }).textContent).toContain(noBriefing);
  });
});
