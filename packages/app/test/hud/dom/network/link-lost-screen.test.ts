// @vitest-environment jsdom

import { currentLocale, formatMessage, messages, setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLinkLostScreen,
  type LinkLostScreen,
  type LinkLostWait,
} from '../../../../src/hud/dom/network/link-lost-screen.js';
import { KICK_COUNTDOWN_MS, type NetLinkLoss } from '../../../../src/hud/network/model.js';

const SECOND_MS = 1000;
const locale = currentLocale();
let screen: LinkLostScreen | null = null;

beforeEach(() => {
  setActiveLocale('eng');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  screen?.dispose();
  screen = null;
  document.body.replaceChildren();
  setActiveLocale(locale);
  vi.unstubAllGlobals();
});

function mount(wait?: () => LinkLostWait) {
  const game = document.createElement('div');
  const order = document.createElement('button');
  order.textContent = 'order';
  game.append(order);
  document.body.append(game);
  const hud = document.createElement('div');
  document.body.append(hud);
  const time = { ms: 100_000 };
  const suspended: boolean[] = [];
  const onLeave = vi.fn();
  screen = createLinkLostScreen({
    hud: { element: hud, currentScale: () => 1 },
    setCameraSuspended: (next) => suspended.push(next),
    onLeave,
    wait,
    now: () => time.ms,
  });
  const dropped = (): Extract<NetLinkLoss, { kind: 'dropped' }> => ({
    kind: 'dropped',
    waitedSinceMs: time.ms,
  });
  const dialog = (): HTMLElement => {
    const found = document.querySelector('.on-link-lost');
    if (!(found instanceof HTMLElement)) throw new Error('no lost-connection window');
    return found;
  };
  const text = (selector: string): string => dialog().querySelector(selector)?.textContent ?? '';
  return { game, order, time, suspended, onLeave, dropped, dialog, text, screen: screen };
}

describe('the lost-connection screen', () => {
  it('takes the page over while the link is lost and gives it back once the relay is heard', () => {
    const { game, order, suspended, dropped, text, screen } = mount();
    order.focus();
    expect(screen.isOpen()).toBe(false);
    screen.refresh(dropped());
    expect(screen.isOpen()).toBe(true);
    expect(game.inert).toBe(true);
    expect(suspended).toEqual([true]);
    const copy = messages().hud.linkLost;
    expect(text('.on-window__title')).toBe(copy.title);
    expect(text('.on-link-lost__message')).toBe(copy.dropped);
    expect(text('.on-link-lost__countdown')).toBe(
      formatMessage(copy.seconds, { seconds: KICK_COUNTDOWN_MS / SECOND_MS }),
    );
    expect(text('.on-link-lost__hint')).toBe(copy.voteOpensIn);
    expect(document.activeElement?.textContent).toBe(copy.leave);
    screen.refresh(null);
    expect(screen.isOpen()).toBe(false);
    expect(game.inert).not.toBe(true);
    expect(suspended).toEqual([true, false]);
    expect(document.activeElement).toBe(order);
  });

  it('cancels an open pick from its second page, which would otherwise hold the top layer above it', () => {
    const { dropped, screen } = mount();
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    let page = 2;
    dialog.addEventListener('cancel', () => {
      page -= 1;
      if (page === 0) dialog.removeAttribute('open');
    });
    document.body.append(dialog);
    screen.refresh(dropped());
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('counts a room’s own wait down and says what follows it', () => {
    const { dropped, text, time, screen } = mount(() => ({
      waitMs: 2 * SECOND_MS,
      running: 'before the win',
      over: 'the win',
    }));
    const loss = dropped();
    screen.refresh(loss);
    expect(text('.on-link-lost__hint')).toBe('before the win');
    time.ms += 2 * SECOND_MS;
    screen.refresh(loss);
    expect(text('.on-link-lost__hint')).toBe('the win');
  });

  it('counts nothing down while no time runs against the player', () => {
    const { dropped, text, screen } = mount(() => ({ waitMs: null, running: 'paused' }));
    screen.refresh(dropped());
    expect(text('.on-link-lost__hint')).toBe('paused');
    expect(document.querySelector<HTMLElement>('.on-link-lost__countdown')?.hidden).toBe(true);
  });

  it('lets no key reach the game and leaves on its one button', () => {
    const { dropped, onLeave, dialog, screen } = mount();
    screen.refresh(dropped());
    const reached: string[] = [];
    window.addEventListener('keydown', (event) => reached.push(event.key));
    for (const key of ['Escape', 'a', '1', 'Tab']) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }
    expect(reached).toEqual([]);
    expect(document.activeElement?.textContent).toBe(messages().hud.linkLost.leave);
    dialog().querySelector('button')?.click();
    expect(onLeave).toHaveBeenCalledOnce();
    // Disposed, the keys are the page's again.
    screen.dispose();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(reached).toEqual(['a']);
  });
});
