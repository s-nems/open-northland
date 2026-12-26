// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import type { RankedPhase, RoomView, ServerMessage } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { networkScreen } from '../../../../src/entries/main-menu/network/index.js';
import { button, connectedScreen, fakeConnection, room, settle } from './screen-support.js';

beforeEach(() => {
  vi.stubGlobal('fetch', async () => {
    throw new Error('no server in this test');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('asks before Esc leaves a room, wherever the focus is, and a second Esc keeps the seat', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const copy = messages().network;
  fake.relay({ kind: 'room', room: room('lobby') });
  const dialog = (): HTMLElement | null => document.querySelector('.main-menu__dialog');

  // A button the room took away leaves the focus on the page.
  (document.activeElement as HTMLElement | null)?.blur();
  expect(screen.escape?.()).toBe(true);
  expect(dialog()?.textContent).toContain(copy.leaveTitle);
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await Promise.resolve();
  expect(dialog()).toBeNull();
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();

  screen.escape?.();
  const leave = [...(dialog()?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent === copy.confirmLeave,
  );
  if (leave === undefined) throw new Error('no leave button');
  leave.click();
  await Promise.resolve();
  expect(fake.client.leaveRoom).toHaveBeenCalledOnce();
  screen.dispose();
});

describe('the question whether to leave a room', () => {
  const { network } = messages();
  const duel = (phase: RankedPhase): RoomView => ({
    ...room(phase === 'open' ? 'lobby' : 'running'),
    ranked: {
      phase,
      choice: { kind: 'veto' },
      rulesRevision: 0,
      mapId: null,
      mapPool: ['forest'],
      speeds: [3],
      nationPool: [1],
      vetoes: 0,
      players: [],
      stakes: null,
      setback: null,
    },
  });
  const starts = (fake: ReturnType<typeof fakeConnection>, view: RoomView): void => {
    fake.relay({ kind: 'room', room: view });
    fake.relay({ kind: 'start' } as ServerMessage);
  };
  type Screen = ReturnType<typeof networkScreen>;
  type Happens = (fake: ReturnType<typeof fakeConnection>, screen: Screen) => void;

  it.each<[string, RoomView, Happens]>([
    ['a ranked match starts', duel('open'), (fake) => starts(fake, duel('playing'))],
    [
      'a ranked room settles its map',
      duel('open'),
      (fake) => fake.relay({ kind: 'room', room: duel('setup') }),
    ],
    [
      'a ranked match is decided',
      duel('playing'),
      (fake) => fake.relay({ kind: 'room', room: duel('decided') }),
    ],
    ['an ordinary game starts', room('lobby'), (fake) => starts(fake, room('running'))],
    ['the host removes the player', room('lobby'), (fake) => fake.relay({ kind: 'left' })],
    ['the link is down', room('lobby'), (fake) => fake.link({ state: 'reconnecting' })],
    [
      'the relay lets nobody back',
      room('lobby'),
      (fake) => fake.link({ state: 'closed', reason: 'replaced' }),
    ],
    ['the screen goes', room('lobby'), (_fake, screen) => screen.dispose()],
  ])('goes unanswered when %s', async (_what, view, happens) => {
    const fake = fakeConnection();
    const screen = await connectedScreen(
      fake,
      vi.fn(async () => undefined),
    );
    fake.relay({ kind: 'room', room: view });
    screen.escape?.();
    const dialog = document.querySelector('.main-menu__dialog');
    const leave = [...(dialog?.querySelectorAll('button') ?? [])].at(-1);
    expect(leave?.textContent).not.toBe(network.stay);
    happens(fake, screen);
    expect(document.querySelector('.main-menu__dialog')).toBeNull();
    // A press that was on its way to it.
    leave?.click();
    await settle();
    expect(fake.client.leaveRoom).not.toHaveBeenCalled();
    const keys = vi.fn();
    window.addEventListener('keydown', keys, { once: true });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    expect(keys).toHaveBeenCalledOnce();
    screen.dispose();
  });

  it('stays through news of the room that change nothing about leaving', async () => {
    const fake = fakeConnection();
    const screen = await connectedScreen(fake, vi.fn());
    fake.relay({ kind: 'room', room: duel('open') });
    screen.escape?.();
    fake.relay({ kind: 'room', room: { ...duel('open'), mapRevision: 1 } });
    const dialog = document.querySelector('.main-menu__dialog');
    if (dialog === null) throw new Error('no question');
    button(dialog, network.confirmLeave).click();
    await settle();
    expect(fake.client.leaveRoom).toHaveBeenCalledOnce();
    screen.dispose();
  });
});
