// @vitest-environment jsdom
import type { SimEvent } from '@open-northland/sim';
import { afterEach, describe, expect, it } from 'vitest';
import { mapNoticesOf, NOTICE_SHOWN_MS, NoticeQueue, sameNotice } from '../../../src/view/script/notices.js';

const ATTACK = { title: 1 };
const REINFORCEMENTS = { title: 2, detail: 3 };
const LANDING = { title: 4 };

afterEach(() => document.body.replaceChildren());

describe('mapNoticesOf', () => {
  it("shows a rule's notice to its seat or every seat, and every one to a viewer of every seat", () => {
    const events: SimEvent[] = [
      { kind: 'missionNotice', seat: 0, notice: ATTACK },
      { kind: 'missionNotice', seat: 1, notice: LANDING },
      { kind: 'missionNotice', seat: null, notice: REINFORCEMENTS },
    ];
    expect(mapNoticesOf(events, 0)).toEqual([ATTACK, REINFORCEMENTS]);
    expect(mapNoticesOf(events, null)).toEqual([ATTACK, LANDING, REINFORCEMENTS]);
  });
});

describe('NoticeQueue', () => {
  it('shows one notice at a time for its span, then the next, dropping a repeat that still waits', () => {
    const queue = new NoticeQueue(sameNotice);
    expect(queue.current(0)).toBeNull();
    queue.push(ATTACK);
    queue.push(REINFORCEMENTS);
    queue.push({ ...REINFORCEMENTS });
    expect(queue.current(10)?.notice).toBe(ATTACK);
    expect(queue.current(10 + NOTICE_SHOWN_MS - 1)?.notice).toBe(ATTACK);
    expect(queue.current(10 + NOTICE_SHOWN_MS)?.notice).toBe(REINFORCEMENTS);
    expect(queue.current(10 + 2 * NOTICE_SHOWN_MS)).toBeNull();
  });
});
