import { vi } from 'vitest';

/** A little over a sixtieth of a second. */
const FRAME_MS = 17;

/** Before the real timers come back: a focus that went with its element has jsdom start a frame on the
 *  fake clock, and it draws no other until that one ran. */
export function finishFakeFrame(): void {
  vi.advanceTimersByTime(FRAME_MS);
}
