// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_MS } from '../../../../../net-server/src/relay/ranked/judge/limits.js';
import {
  createRankedBanner,
  holdBanner,
  RESUME_COUNTDOWN_SECONDS,
} from '../../../../src/hud/dom/ranked/banner.js';
import type { RankedHold } from '../../../../src/hud/ranked/model.js';

const SECOND_MS = 1000;

afterEach(() => document.body.replaceChildren());

const actions = () => ({ resume: vi.fn(), takeWin: vi.fn(), keepWaiting: vi.fn(), showResult: vi.fn() });

function press(hold: RankedHold, index: number) {
  const pressed = actions();
  holdBanner(hold, pressed)?.actions[index]?.run();
  return Object.entries(pressed).flatMap(([name, run]) => (run.mock.calls.length > 0 ? [name] : []));
}

describe('the banner of a held ranked match', () => {
  it('lets either player resume, and offers the win with a way to wait that goes once taken', () => {
    const claim: RankedHold = { kind: 'claim', nick: 'Bjorn', seconds: 60 };
    expect(press({ kind: 'paused', by: { nick: 'Bjorn', used: 2 } }, 0)).toEqual(['resume']);
    expect([press(claim, 0), press(claim, 1)]).toEqual([['takeWin'], ['keepWaiting']]);
    expect(holdBanner({ ...claim, seconds: null }, actions())?.actions).toHaveLength(1);
  });

  it('promises the countdown the relay runs', () => {
    expect(RESUME_COUNTDOWN_SECONDS * SECOND_MS).toBe(COUNTDOWN_MS);
  });

  it('leaves the start to its card', () => {
    expect(holdBanner({ kind: 'countdown', cause: 'start', seconds: 5 }, actions())).toBeNull();
    expect(holdBanner({ kind: 'countdown', cause: 'resume', seconds: 5 }, actions())?.seconds).toBe(5);
  });

  it('keeps the focused button while its times run, and tells a screen reader each state once', () => {
    const banner = createRankedBanner(document.body);
    const show = (seconds: number) =>
      banner.show(holdBanner({ kind: 'claim', nick: 'Bjorn', seconds }, actions()));
    show(60);
    const button = document.querySelector('button');
    button?.focus();
    const told = document.querySelector('[role="status"]')?.textContent;
    show(59);
    expect(document.activeElement).toBe(button);
    expect(document.querySelector('[role="status"]')?.textContent).toBe(told);
    banner.show(null);
    expect(document.querySelector<HTMLElement>('.on-ranked-banner')?.hidden).toBe(true);
  });
});
