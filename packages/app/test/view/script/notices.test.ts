// @vitest-environment jsdom
import type { SimEvent } from '@open-northland/sim';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mapNoticesOf,
  mountScriptNotices,
  NOTICE_SHOWN_MS,
  NoticeQueue,
  noticeText,
  sameNotice,
} from '../../../src/view/script/notices.js';

const ATTACK = { title: 1 };
const REINFORCEMENTS = { title: 2, detail: 3 };
const LANDING = { title: 4 };
const LIGHT_ARMOR = { title: 5, detail: 6 };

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

describe('noticeText', () => {
  const table: Record<number, string> = { 2: 'Reinforcements!', 3: 'A fleet.', 5: 'Stronger.' };
  const mapText = (id: number): string | undefined => table[id];

  it('reads the title and detail from the map strings, showing none without a title', () => {
    expect(noticeText(REINFORCEMENTS, mapText)).toEqual({ title: 'Reinforcements!', detail: 'A fleet.' });
    expect(noticeText(LIGHT_ARMOR, mapText)).toEqual({ title: 'Stronger.' });
    expect(noticeText(ATTACK, mapText)).toBeNull();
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

describe('mountScriptNotices', () => {
  it('shows a notice raised again while it stands as a fresh one once the first runs out', () => {
    const plane = document.createElement('div');
    document.body.append(plane);
    let nowMs = 0;
    const notices = mountScriptNotices({
      plane,
      mapText: () => 'Ships are landing!',
      now: () => nowMs,
      seat: () => 0,
    });
    const landing: SimEvent[] = [{ kind: 'missionNotice', seat: 0, notice: LANDING }];
    notices.onEvents(landing);
    notices.frame();
    const first = plane.firstElementChild;
    nowMs = NOTICE_SHOWN_MS / 2;
    notices.onEvents(landing);
    notices.frame();
    expect(plane.firstElementChild).toBe(first);
    nowMs = NOTICE_SHOWN_MS;
    notices.frame();
    expect(plane.children).toHaveLength(1);
    expect(plane.firstElementChild).not.toBe(first);
    notices.dispose();
  });
});
