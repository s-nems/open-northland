import { describe, expect, it } from 'vitest';
import {
  HOVER_CLOSE_DELAY_MS,
  HOVER_OPEN_DWELL_MS,
  HOVER_REARM_PX,
  hoverDue,
  hoverOpenKey,
  hoverPinned,
  hoverPointer,
  hoverTick,
  type PointerAt,
  STACK_HOVER_IDLE,
  type StackHover,
} from '../../../../src/hud/dom/notices/hover.js';

const AT: PointerAt = { x: 100, y: 200 };
const STACK_A = 'hunger';
const STACK_B = 'tired';

/** Rest on `key` from time 0 until its dwell has run out. */
function hoverOpened(key: string): StackHover {
  const resting = hoverPointer(STACK_HOVER_IDLE, key, AT, 0).state;
  const step = hoverTick(resting, HOVER_OPEN_DWELL_MS);
  expect(step.action).toEqual({ kind: 'open', key });
  return step.state;
}

describe('stack hover intent', () => {
  it('stays open across the gap into its rows and closes after the leave delay', () => {
    const open = hoverOpened(STACK_A);
    const gap = hoverPointer(open, null, AT, 1000).state;
    expect(hoverTick(gap, 1000 + HOVER_CLOSE_DELAY_MS - 1).action).toBeNull();
    const rows = hoverPointer(gap, STACK_A, AT, 1000 + HOVER_CLOSE_DELAY_MS / 2).state;
    expect(hoverOpenKey(rows)).toBe(STACK_A);
    expect(hoverDue(rows)).toBeNull();
    const gone = hoverPointer(rows, null, AT, 2000).state;
    expect(hoverTick(gone, 2000 + HOVER_CLOSE_DELAY_MS).action).toEqual({ kind: 'close' });
  });

  it('opens nothing by hover until a still pointer moves on after a close', () => {
    const open = hoverOpened(STACK_A);
    const leaving = hoverPointer(open, null, AT, 1000).state;
    const closed = hoverTick(leaving, 1000 + HOVER_CLOSE_DELAY_MS).state;
    // The cards below slid up: another stack is under the still pointer now.
    const slid = hoverPointer(closed, STACK_B, AT, 1400).state;
    expect(slid.phase.kind).toBe('idle');
    expect(hoverTick(slid, 1400 + 10 * HOVER_OPEN_DWELL_MS).action).toBeNull();
    const nudged = hoverPointer(slid, STACK_B, { x: AT.x + HOVER_REARM_PX - 1, y: AT.y }, 1500).state;
    expect(nudged.phase.kind).toBe('idle');
    const moved = hoverPointer(nudged, STACK_B, { x: AT.x, y: AT.y + HOVER_REARM_PX }, 1600).state;
    expect(moved.phase).toEqual({ kind: 'dwell', key: STACK_B, since: 1600 });
  });

  it('never opens or closes by hover while a stack is pinned', () => {
    const pinned = hoverPinned(STACK_HOVER_IDLE, STACK_A);
    const elsewhere = hoverPointer(pinned, STACK_B, AT, 0).state;
    expect(elsewhere.phase).toEqual({ kind: 'pinned', key: STACK_A });
    expect(hoverDue(elsewhere)).toBeNull();
    expect(hoverTick(elsewhere, 10 * HOVER_OPEN_DWELL_MS).action).toBeNull();
    expect(hoverPointer(elsewhere, null, AT, 0).state.phase.kind).toBe('pinned');
  });
});
