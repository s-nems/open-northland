// @vitest-environment jsdom
import type { HudModel } from '@open-northland/render';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { createHudSystemBar } from '../../../../src/hud/dom/system/bar.js';
import { formatSimClock } from '../../../../src/hud/summary/model.js';

afterEach(() => {
  document.body.replaceChildren();
});

/** A peace with one minute and five seconds left at tick 0. */
const PEACE_LEFT_SECONDS = 65;

const modelAt = (tick: number): HudModel => ({ tick, player: 0, population: 0, jobs: [], stocks: [] });

const barDeps = () => ({
  summary: { paintGood: () => {}, goodIdOf: () => undefined, goodLabel: (goodId: string) => goodId },
  onPauseToggle: () => {},
  onSpeed: () => {},
  onMenu: () => {},
});

/** A spectator's bar over two seats, watching the first; its document listeners go with the test. */
function observerBar(matchSummary?: () => void) {
  const bar = createHudSystemBar(document.body, {
    ...barDeps(),
    observer: {
      seats: [{ player: 0 }, { player: 1 }],
      viewer: switchableViewerSeat(0),
      onWatch: () => {},
      standings: () => [],
      army: () => {
        throw new Error('no breakdown is opened');
      },
      matchSummary,
    },
  });
  onTestFinished(() => bar.dispose());
  return bar;
}

describe('the system bar', () => {
  it('offers a spectator the match summary only when it is given one to open', () => {
    let opened = 0;
    observerBar(() => {
      opened += 1;
    });
    const button = document.querySelector<HTMLButtonElement>('.on-bar__summary');
    expect(button?.getAttribute('aria-label')).toBeTruthy();
    button?.click();
    expect(opened).toBe(1);

    document.body.replaceChildren();
    observerBar();
    expect(document.querySelector('.on-bar__summary')).toBeNull();
  });

  it('takes Escape itself while its seat list is open, and no longer once it closed', () => {
    const bar = observerBar();
    const escapeKey = (): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    expect(bar.takesEscape(escapeKey())).toBe(false);
    document.querySelector<HTMLButtonElement>('.on-picker__button')?.click();
    expect(bar.takesEscape(escapeKey())).toBe(true);
    document.body.dispatchEvent(escapeKey());
    expect(bar.takesEscape(escapeKey())).toBe(false);
  });

  it('shows the peace as its time left in its own cell, named for assistive tech, gone once it ends', () => {
    const bar = createHudSystemBar(document.body, barDeps());
    const peace = document.querySelector<HTMLElement>('.on-peace');
    const endsAt = PEACE_LEFT_SECONDS * TICKS_PER_SECOND;

    bar.update(modelAt(0), endsAt);
    expect(peace?.hidden).toBe(false);
    expect(peace?.textContent).toBe('1:05');
    expect(peace?.querySelector('svg')).not.toBeNull();
    expect(peace?.getAttribute('aria-label')).toContain('1:05');
    expect(peace?.dataset.tip).not.toContain('1:05');

    bar.update(modelAt(endsAt), null);
    expect(peace?.hidden).toBe(true);
    bar.dispose();
  });

  it('reads a recording watch as current time over the recording end, its fill following the ticks', () => {
    // An hour's recording, watched halfway in.
    const untilTick = 60 * 60 * TICKS_PER_SECOND;
    const bar = createHudSystemBar(document.body, { ...barDeps(), replay: { untilTick } });
    const progress = document.querySelector<HTMLElement>('.on-replay-progress');
    const text = progress?.querySelector<HTMLElement>('.on-replay-progress__text');
    const fill = progress?.querySelector<HTMLElement>('.on-replay-progress__fill');
    expect(progress).not.toBeNull();
    // One time cell: the watch's playback time is the progress cell's, so no clock beside it.
    expect(document.querySelector('.on-clock')).toBeNull();

    const half = untilTick / 2;
    bar.update(modelAt(half), null);
    expect(text?.textContent).toBe(`${formatSimClock(half)} / ${formatSimClock(untilTick)}`);
    expect(fill?.style.width).toBe('50%');
    expect(progress?.getAttribute('aria-valuenow')).toBe(`${half}`);
    expect(progress?.getAttribute('aria-valuemax')).toBe(`${untilTick}`);

    // Past the recording's end the cell holds at its full length, never overfills.
    bar.update(modelAt(untilTick + 500), null);
    expect(fill?.style.width).toBe('100%');
    bar.dispose();
    expect(document.querySelector('.on-replay-progress')).toBeNull();
  });

  it('keeps no progress cell for a session that plays no recording', () => {
    const bar = createHudSystemBar(document.body, barDeps());
    bar.update(modelAt(60), null);
    expect(document.querySelector('.on-replay-progress')).toBeNull();
    expect(document.querySelector('.on-clock')?.textContent).toBe(formatSimClock(60));
    bar.dispose();
  });

  it('keeps the plain tempo control for a recording watch, the segments pressed with the tempo', () => {
    const asked: string[] = [];
    const bar = createHudSystemBar(document.body, {
      ...barDeps(),
      devSpeeds: true,
      replay: { untilTick: 6000 },
      onSpeed: (state) => asked.push(state),
    });
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.on-speed button')];
    const segments = buttons.filter((button) => button.textContent !== '❚❚');
    // The watch drives the tempos the session names, bench ones included, just as a live one does.
    expect(segments.slice(0, -1).map((button) => button.textContent)).toEqual([
      '×1',
      '×2',
      '×3',
      '×5',
      '×10',
      '×30',
      '×60',
    ]);
    // The unlimited tempo carries its glyph rather than a number.
    expect(segments.at(-1)?.querySelector('svg')).not.toBeNull();
    for (const button of buttons) expect(button.hidden).toBe(false);

    bar.setSpeed({ running: 'fast', paused: false });
    expect(segments[1]?.getAttribute('aria-pressed')).toBe('true');
    segments[1]?.click();
    expect(asked).toEqual(['fast']);
    bar.dispose();
  });
});
