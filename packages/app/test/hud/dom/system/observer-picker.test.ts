// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { withComputerLevel, withSeatNick } from '@open-northland/world/game/match/seat-names';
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
  it('names each view by its label alone, the two whole-map views by icon on one row', () => {
    const copy = messages().hud.observer;
    const { options } = mount();
    expect(options.map((o) => o.getAttribute('aria-label'))).toEqual([
      copy.playersSight,
      copy.wholeMap,
      'Duchy 1',
      withComputerLevel('Duchy 3', 'hard'),
    ]);
    const [sight, revealed] = options;
    expect(sight?.parentElement?.classList.contains('on-picker__modes')).toBe(true);
    expect(revealed?.parentElement).toBe(sight?.parentElement);
    expect([sight?.title, sight?.textContent]).toEqual([copy.playersSight, '`']);
    for (const key of document.querySelectorAll('.on-key'))
      expect(key.getAttribute('aria-hidden')).toBe('true');
  });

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

  it('leads a seat with the nick of who sits in it, read anew when the list opens and on the button', () => {
    const sitting = new Map([[FIRST_SEAT, 'Seba']]);
    const { picker, button, options } = mount((player) => sitting.get(player));
    expect(options.slice(2).map((o) => o.getAttribute('aria-label'))).toEqual([
      withSeatNick('Seba', 'Duchy 1'),
      withComputerLevel('Duchy 3', 'hard'),
    ]);
    options[2]?.click();
    picker.refresh();
    expect(button.querySelector('b')?.textContent).toBe(withSeatNick('Seba', 'Duchy 1'));

    // Seba turned to watching and Ania took the computer's seat.
    sitting.delete(FIRST_SEAT);
    sitting.set(SECOND_SEAT, 'Ania');
    picker.refresh();
    expect(button.querySelector('b')?.textContent).toBe('Duchy 1');
    button.click();
    const reopened = ['Duchy 1', withSeatNick('Ania', 'Duchy 3')];
    expect(options.slice(2).map((o) => o.querySelector('.on-seat__name')?.textContent)).toEqual(reopened);
    expect(options.slice(2).map((o) => o.getAttribute('aria-label'))).toEqual(reopened);
  });
});
