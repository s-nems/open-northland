// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { expect, it, vi } from 'vitest';
import { button, EU, fakeConnection, freshPage, lobby, NA, pings, reached } from '../screen-support.js';

const { network } = messages();
freshPage();

it('leads to the fastest region by itself', async () => {
  const america = fakeConnection(NA);
  const { screen, urls, entryTicket } = lobby([america]);
  await reached(america);
  expect(urls()).toEqual([NA]);
  expect(entryTicket).toHaveBeenCalledExactlyOnceWith(NA);
  await america.letIn();
  expect(button(screen.element, network.newRoom).disabled).toBe(false);
  screen.dispose();
});

it('waits for the pings', async () => {
  const answers = new Map<string, (ms: number) => void>();
  const america = fakeConnection(NA);
  const { screen, urls, entryTicket } = lobby([america], {
    ping: (url) => new Promise((resolve) => answers.set(url, resolve)),
  });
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
  await reached(america);
  expect(urls()).toEqual([NA]);
  screen.dispose();
});

it('tries a region that answers no ping too before it says that none answers', async () => {
  const [europe, america] = [fakeConnection(EU), fakeConnection(NA)];
  const { screen, urls, text } = lobby([europe, america], { ping: pings({ [EU]: 300 }) });
  await reached(europe);
  europe.link({ state: 'reconnecting' });
  await reached(america);
  expect(urls()).toEqual([EU, NA]);
  expect(text()).not.toContain(network.entry.noRegion);
  screen.dispose();
});
