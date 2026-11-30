// @vitest-environment jsdom
import type { BriefingVoice, HypertextBlock, HypertextCallback } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BookReading,
  createBookWindow,
  type ShownCallback,
} from '../../../../src/hud/dom/mission-book/book-window.js';
import type { BriefingVoicePlayer } from '../../../../src/hud/dom/mission-book/voice-row.js';
import type { CameraGestures } from '../../../../src/view/camera/index.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/** Which of a briefing chapter's on-screen callbacks the book window hands on after a layout. The
 *  document has no layout here, so every page window and marker is stubbed to one visible box. */

const PAGE = 500;
const BOX = DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 500 });
const NODE: HypertextCallback['args'] = [1000, 296, 188];
const SOUND: HypertextCallback['args'] = [2000, 3, 0];

const brief: BookReading = { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 };

function text(line: string): HypertextBlock {
  return { kind: 'text', style: 'body', text: line };
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(BOX.width);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(BOX.width);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(BOX);
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    const style = computed(el);
    return new Proxy(style, { get: (s, key) => (key === 'columnGap' ? '20px' : Reflect.get(s, key)) });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A player whose current line is `playing`; it records its stops. */
function voicePlayer(playing: BriefingVoice | null) {
  const stops: number[] = [];
  const player: BriefingVoicePlayer = {
    has: () => true,
    available: () => true,
    play: () => undefined,
    stop: () => stops.push(stops.length),
    toggle: () => undefined,
    seek: () => undefined,
    rate: () => 1,
    setRate: () => undefined,
    state: () => ({ voice: playing, status: 'playing', positionS: 0, durationS: 0 }),
  };
  return { player, stops };
}

function mountWindow(
  blocks: readonly HypertextBlock[],
  voice: BriefingVoicePlayer | null = null,
  lang: string | null = 'pol',
  camera: CameraGestures = STILL_CAMERA,
) {
  const shown: (ShownCallback | null)[] = [];
  const fired: HypertextCallback['args'][] = [];
  const book = createBookWindow({
    infoRows: () => [],
    voice,
    plane: document.body,
    camera,
    chapters: () => [PAGE],
    page: () => ({ title: '', blocks, lang }),
    goals: () => [],
    missionName: 'Test',
    history: null,
    missionHuman: () => null,
    pictureUrl: (file) => file,
    onShowOnMap: () => undefined,
    onCallback: (callback) => {
      shown.push(callback);
      if (callback !== null) fired.push(callback.args);
    },
    takeGoalMarks: () => new Map(),
    translateTarget: () => 'auto',
    onTranslateTarget: () => {},
    translateEnabled: () => true,
    onDismiss: () => undefined,
    cue: () => undefined,
  });
  return { book, fired, shown };
}

describe('the book window`s page language', () => {
  it.each([
    ['pol', 'pl'],
    ['chs', 'zh-Hans'],
    ['cht', 'zh-Hant'],
  ])('tags a %s page with %s, which picks its line breaking', (lang, tag) => {
    const { book } = mountWindow([text('第一章')], null, lang);
    book.open({ reading: brief, arrival: true, paused: false });
    expect(document.querySelector('.on-book__flow')?.getAttribute('lang')).toBe(tag);
  });
});

describe('the book window`s briefing callbacks', () => {
  it('hands on only the last callback the spread shows, as the original keeps one pending', () => {
    const { book, fired, shown } = mountWindow([
      { kind: 'callback', args: NODE },
      text('Title'),
      { kind: 'callback', args: SOUND },
      text('Body'),
    ]);
    book.open({ reading: brief, arrival: true, paused: false });
    expect(fired.length).toBeGreaterThan(0);
    expect(new Set(fired.map((args) => args.join()))).toEqual(new Set([SOUND.join()]));
    expect(shown.at(-1)).toEqual({ args: SOUND, lang: 'pol', chapter: 0 });
  });

  it('hands on nothing on the goals tab or while the book is closed', () => {
    const { book, fired, shown } = mountWindow([{ kind: 'callback', args: NODE }, text('Body')]);
    book.open({ reading: { ...brief, tab: 'goals' }, arrival: false, paused: false });
    expect(fired).toEqual([]);
    expect(shown.every((callback) => callback === null)).toBe(true);
    book.open({ reading: brief, arrival: false, paused: false });
    expect(fired.at(-1)).toEqual(NODE);
    book.close();
    const count = fired.length;
    book.rebuild();
    expect(fired).toHaveLength(count);
  });
});

describe('the book window`s narration player', () => {
  const voiced: readonly HypertextBlock[] = [{ kind: 'callback', args: SOUND }, text('Body')];

  it('sits in the foot of a voiced chapter, outside the turning text', () => {
    const { book } = mountWindow(voiced, voicePlayer(null).player);
    book.open({ reading: brief, arrival: false, paused: false });
    expect(document.querySelectorAll('.on-voice')).toHaveLength(1);
    expect(document.querySelector('.on-book__foot .on-voice')).not.toBeNull();
    expect(document.querySelector('.on-book__flow .on-voice')).toBeNull();
  });

  it('silences another chapter`s line, never its own', () => {
    const own = voicePlayer({ lang: 'pol', id: SOUND[1] });
    mountWindow(voiced, own.player).book.open({ reading: brief, arrival: false, paused: false });
    expect(own.stops).toEqual([]);
    document.body.replaceChildren();
    const other = voicePlayer({ lang: 'pol', id: SOUND[1] + 1 });
    mountWindow(voiced, other.player).book.open({ reading: brief, arrival: false, paused: false });
    expect(other.stops).toHaveLength(1);
  });
});

describe('the book window`s arrival dim', () => {
  it('hands the camera the wheel and middle press over the dimmed map, the book keeping its own', () => {
    const handed: string[] = [];
    const camera: CameraGestures = {
      key: () => false,
      press: (event) => handed.push(`press ${(event.target as HTMLElement).className}`),
      wheel: (event) => handed.push(`wheel ${(event.target as HTMLElement).className}`),
    };
    const { book } = mountWindow([text('Body')], null, 'pol', camera);
    book.open({ reading: brief, arrival: true, paused: true });
    for (const selector of ['.on-book-scene__dim', '.on-book']) {
      const target = document.querySelector(selector);
      target?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true }));
      target?.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true }));
    }
    expect(handed).toEqual(['wheel on-book-scene__dim', 'press on-book-scene__dim']);
  });
});
