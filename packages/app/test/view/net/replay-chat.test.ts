// @vitest-environment jsdom

import { afterEach, expect, it } from 'vitest';
import type { NetChatLine } from '../../../src/hud/network/model.js';
import { mountReplayChat, type ReplayChat } from '../../../src/view/net/replay-chat.js';

/** A replay brings the room's chat up as it was said, in the live log, to be read and not answered. */

const LAST_TICK = 100;
/** Longer than the log keeps a line up. */
const LONG_MS = 60_000;

let chat: ReplayChat | null = null;
afterEach(() => {
  chat?.dispose();
  chat = null;
});

const said = (text: string, tick: number | null): NetChatLine => ({ from: 'Ania', text, at: 0, tick });
const LINES = [
  said('lobby', null),
  said('early', 40),
  said('late', 70),
  said('after the end', LAST_TICK + 9),
];

function mounted(paused: () => boolean = () => false) {
  let nowMs = 0;
  const mount = mountReplayChat({
    lines: LINES,
    untilTick: LAST_TICK,
    scale: () => 1,
    paused,
    now: () => nowMs,
  });
  chat = mount;
  const log = (): Element => {
    const found = document.body.querySelector('[role="log"]');
    if (found === null) throw new Error('no chat log');
    return found;
  };
  return {
    /** The lines standing once the playback drew `tick`, `afterMs` of wall time after its last frame. */
    at(tick: number, afterMs = 0): string[] {
      nowMs += afterMs;
      mount.frame(tick);
      const lines = log().firstElementChild;
      if (!(lines instanceof HTMLElement) || lines.style.opacity === '0') return [];
      return [...lines.children].map((row) => row.lastChild?.textContent ?? '');
    },
    log,
  };
}

it('shows each line from the tick it was said on, and takes it down again when set back', () => {
  const { at } = mounted();
  expect(at(1)).toEqual(['lobby']);
  expect(at(39)).toEqual(['lobby']);
  expect(at(40)).toEqual(['lobby', 'early']);
  // Fast playback steps over ticks.
  expect(at(75)).toEqual(['lobby', 'early', 'late']);
  expect(at(50)).toEqual(['lobby', 'early']);
  // Nothing plays past the end, so what was said there comes with it.
  expect(at(LAST_TICK)).toEqual(['lobby', 'early', 'late', 'after the end']);
});

it('lets the lines fade as a live log does, but leaves them up over a pause', () => {
  let paused = false;
  const { at } = mounted(() => paused);
  at(40);
  paused = true;
  expect(at(40, LONG_MS)).toEqual(['lobby', 'early']);
  paused = false;
  expect(at(41, LONG_MS)).toEqual([]);
});

it('opens no line to type in', () => {
  const { at, log } = mounted();
  at(1);
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  document.dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(false);
  expect(log().querySelector('input')).toBeNull();
});
