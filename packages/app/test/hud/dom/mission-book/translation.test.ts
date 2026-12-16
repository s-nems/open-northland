// @vitest-environment jsdom

import type { MissionPage } from '@open-northland/world/game/map/mission-brief';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BookWindowDeps,
  createBookWindow,
  type MissionBookTranslation,
} from '../../../../src/hud/dom/mission-book/book-window.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

beforeEach(() => {
  // jsdom has no popover API, so the list's opening is a no-op.
  const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
  proto.showPopover = () => undefined;
  proto.hidePopover = () => undefined;
  // jsdom lays out nothing and ships neither observer nor font set.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Mounts an open book window on a bare plane. */
function mount(translation?: MissionBookTranslation): { scene: HTMLElement; cues: string[] } {
  const plane = document.createElement('div');
  document.body.append(plane);
  const cues: string[] = [];
  const deps: BookWindowDeps = {
    plane,
    camera: STILL_CAMERA,
    chapters: () => [null],
    page: (): MissionPage => ({ title: 'Wyspy', blocks: [], lang: 'pol' }),
    goals: () => [],
    infoRows: () => [],
    missionName: 'Wyspy',
    history: null,
    missionHuman: () => null,
    pictureUrl: () => '',
    onShowOnMap: () => undefined,
    onCallback: () => undefined,
    voice: null,
    takeGoalMarks: () => new Map(),
    onDismiss: () => undefined,
    ...(translation !== undefined ? { translation } : {}),
    cue: (cue) => cues.push(cue),
  };
  const book = createBookWindow(deps);
  book.open({
    reading: { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 },
    arrival: false,
    paused: false,
  });
  return { scene: book.element, cues };
}

describe('the mission book translation', () => {
  it('has no language menu and no notice for a world without translation', () => {
    const { scene } = mount();
    expect(scene.querySelector('.on-book__translate')).toBeNull();
    expect(scene.querySelector<HTMLElement>('.on-book__translate-notice')?.hidden).toBe(true);
  });

  it('carries the language menu on the book, stores its pick with a cue and says when it is down', () => {
    const picks: string[] = [];
    const { scene, cues } = mount({
      language: { enabled: () => true, choice: () => 'auto', pick: (choice) => picks.push(choice) },
      notice: () => 'Down for now.',
    });
    const menu = scene.querySelector<HTMLElement>('.on-book .on-book__translate');
    expect(menu?.hidden).toBe(false);
    menu?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="false"]')?.click();
    expect(picks).toHaveLength(1);
    expect(cues).toContain('confirm');
    const notice = scene.querySelector<HTMLElement>('.on-book__translate-notice');
    expect(notice?.hidden).toBe(false);
    expect(notice?.textContent).toBe('Down for now.');
  });

  it('hides the menu while the option is off', () => {
    const { scene } = mount({
      language: { enabled: () => false, choice: () => 'auto', pick: () => undefined },
      notice: () => null,
    });
    expect(scene.querySelector<HTMLElement>('.on-book__translate')?.hidden).toBe(true);
  });
});
