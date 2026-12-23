// @vitest-environment jsdom

import { switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { createHudSystemBar } from '../../../../src/hud/dom/system/bar.js';

afterEach(() => {
  document.body.replaceChildren();
});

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
});
