// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import { expect, it, vi } from 'vitest';
import { NICK } from '../rooms.js';
import { EU, enter, fakeConnection, freshPage, lobby, NA, pings, reached } from '../screen-support.js';

const { network } = messages();
freshPage();

it('leads to the fastest region, and asks for none', async () => {
  const america = fakeConnection(NA);
  const { screen, urls, entryTicket, text } = lobby([america]);
  await enter(screen);
  expect(screen.element.querySelector('.network-entry [role="radio"]')).toBeNull();
  await reached(america);
  expect(urls()).toEqual([NA]);
  expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
  await america.letIn();
  expect(text()).toContain(formatMessage(network.connected, { nick: NICK }));
  screen.dispose();
});

it('waits for the pings of a button pressed before they are in', async () => {
  const answers = new Map<string, (ms: number) => void>();
  const america = fakeConnection(NA);
  const { screen, urls, entryTicket } = lobby([america], {
    ping: (url) => new Promise((resolve) => answers.set(url, resolve)),
  });
  await enter(screen);
  answers.get(EU)?.(120);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(entryTicket).not.toHaveBeenCalled();
  answers.get(NA)?.(40);
  await reached(america);
  expect(urls()).toEqual([NA]);
  screen.dispose();
});

it('takes the best so far when a region keeps it waiting for its ping', async () => {
  vi.useFakeTimers();
  const europe = fakeConnection(EU);
  const { screen, urls } = lobby([europe], {
    ping: (url) => (url === EU ? Promise.resolve(120) : new Promise(() => undefined)),
  });
  await enter(screen);
  await vi.advanceTimersByTimeAsync(1000);
  expect(urls()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(urls()).toEqual([EU]);
  screen.dispose();
});

it('takes the nearest region although its last ping was lost', async () => {
  const america = fakeConnection(NA);
  const answers = [null, 40];
  const { screen, urls } = lobby([america], {
    ping: async (url) => (url === NA ? (answers.shift() ?? null) : url === EU ? 120 : null),
  });
  // The first pings are in, one of them lost.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await enter(screen);
  await reached(america);
  expect(urls()).toEqual([NA]);
  screen.dispose();
});

it('tries a region that answers no ping too before it says that none answers', async () => {
  const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
  const { screen, urls, text } = lobby([europe, america], { ping: pings({ [EU]: 300 }) });
  await enter(screen);
  await reached(europe);
  europe.link({ state: 'reconnecting' });
  await reached(america);
  expect(urls()).toEqual([EU, NA]);
  expect(text()).not.toContain(network.entry.noRegion);
  screen.dispose();
});
