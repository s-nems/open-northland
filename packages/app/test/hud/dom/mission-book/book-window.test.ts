// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import type { MissionPage } from '@open-northland/world/game/map/mission-brief';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BookFilms,
  type BookReading,
  createBookWindow,
} from '../../../../src/hud/dom/mission-book/book-window.js';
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

/** The book open on a plane, showing `page` as its one chapter. */
function mount(
  page: MissionPage = { title: '', blocks: [], lang: null },
  films?: BookFilms,
  pictureUrl: (file: string) => string | null = () => null,
): HTMLElement {
  const plane = document.createElement('div');
  document.body.append(plane);
  const book = createBookWindow({
    ...(films === undefined ? {} : { films }),
    plane,
    camera: STILL_CAMERA,
    chapters: () => [null],
    page: () => page,
    goals: () => [],
    infoRows: () => [],
    missionName: '',
    history: null,
    missionHuman: () => null,
    pictureUrl,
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

describe('a film`s poster in the book', () => {
  it('plays its film from the poster`s button and names the film to assistive tech', () => {
    const played: string[] = [];
    const poster = { kind: 'picture', file: 'aa.png', width: 320, height: 180, film: 'f00d' } as const;
    const plane = mount(
      { title: '', blocks: [poster], lang: null },
      { label: () => 'Intro', missing: () => false, play: (id) => played.push(id) },
      (file) => file,
    );
    const button = plane.querySelector<HTMLButtonElement>('.on-book__film');
    expect(button?.getAttribute('aria-label')).toBe(messages().film.playNamed.replace('{name}', 'Intro'));
    button?.click();
    expect(played).toEqual(['f00d']);
  });
});
