// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import {
  PLAYERS_SIGHT,
  switchableViewerSeat,
  type WatchTarget,
} from '@open-northland/world/game/viewer-seat';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { createObserverPicker } from '../../../../src/hud/dom/system/observer-picker.js';

afterEach(() => {
  document.body.replaceChildren();
});

const FIRST_SEAT = 0;
const SECOND_SEAT = 2;

function mount(nickOf?: (player: number) => string | undefined) {
  const viewer = switchableViewerSeat(PLAYERS_SIGHT);
  const picked: WatchTarget[] = [];
  const picker = createObserverPicker({
    seats: [
      { player: FIRST_SEAT, name: 'Duchy' },
      { player: SECOND_SEAT, name: 'Duchy', level: 'hard' },
    ],
    nickOf,
    viewer,
    bindings: DEFAULT_KEY_BINDINGS,
    onWatch: (target) => {
      picked.push(target);
      viewer.watch(target);
    },
  });
  document.body.append(picker.element);
  // Its document listeners outlive the DOM a test clears: an open list would keep eating Escape.
  onTestFinished(() => picker.dispose());
  picker.refresh();
  const button = picker.element.querySelector('.on-picker__button');
  if (!(button instanceof HTMLButtonElement)) throw new Error('no picker button');
  button.click();
  const options = [...picker.element.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  return { picker, viewer, picked, button, options };
}

describe('observer picker', () => {
  it('shows a whole-map view on the button by icon and a seat by name', () => {
    const copy = messages().hud.observer;
    const { picker, button, options, picked } = mount();
    expect([button.title, button.querySelector('b')?.hidden]).toEqual([copy.playersSight, true]);
    options[2]?.click();
    picker.refresh();
    expect(picked).toEqual([FIRST_SEAT]);
    expect([button.title, button.querySelector('b')?.textContent]).toEqual(['', 'Duchy 1']);
    expect(options[2]?.getAttribute('aria-selected')).toBe('true');
  });
});
