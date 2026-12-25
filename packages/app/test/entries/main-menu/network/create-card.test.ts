// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomCard, type NewRoom } from '../../../../src/entries/main-menu/network/create-card.js';
import { AP, EU, NA, regionsAt } from './server/support.js';

const NOWHERE = regionsAt({}).pings;

afterEach(() => {
  document.body.replaceChildren();
});

it('locks the room with the trimmed password and leaves a blank one out', async () => {
  const create = vi.fn(async (_room: NewRoom) => undefined);
  const card = createRoomCard(create, NOWHERE);
  document.body.append(card.element);
  const password = card.element.querySelector<HTMLInputElement>('input[type="password"]');
  if (password === null) throw new Error('no password field');
  // A saved login filled in here would lock the room unseen.
  expect(password.autocomplete).toBe('new-password');
  const submit = async (typed: string): Promise<NewRoom | undefined> => {
    password.value = typed;
    create.mockClear();
    card.element.requestSubmit();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    return create.mock.calls[0]?.[0];
  };
  const name = messages().network.defaultRoomName;
  expect(await submit('  sekret ')).toEqual({ name, ranked: false, region: null, password: 'sekret' });
  expect(await submit('   ')).toEqual({ name, ranked: false, region: null });
  card.dispose();
});

it('says why no room was made and takes another try', async () => {
  const create = vi.fn(async (_room: NewRoom) => {
    throw new Error('no maps here');
  });
  const card = createRoomCard(create, NOWHERE);
  document.body.append(card.element);
  card.element.requestSubmit();
  await vi.waitFor(() => expect(card.element.textContent).toContain('no maps here'));
  expect(card.element.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(false);
  card.dispose();
});

it('offers a ranked room while there are ranked games, under its own ready-made name', async () => {
  const create = vi.fn(async (_room: NewRoom) => undefined);
  const card = createRoomCard(create, NOWHERE);
  document.body.append(card.element);
  const words = messages().networkRanked.create;
  const { defaultRoomName } = messages().network;
  const [ordinary, ranked] = card.element.querySelectorAll<HTMLButtonElement>('.main-menu__seg button');
  const name = card.element.querySelector<HTMLInputElement>('input');
  if (ordinary === undefined || ranked === undefined || name === null) throw new Error('an incomplete card');
  expect(ranked.disabled).toBe(true);
  card.offerRanked(true);
  ranked.click();
  expect(name.value).toBe(words.defaultName);
  card.element.requestSubmit();
  await vi.waitFor(() =>
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: words.defaultName,
      ranked: true,
      region: null,
    }),
  );
  // Ranked games close under the player's hands: the card is an ordinary one again.
  card.offerRanked(false);
  expect(name.value).toBe(defaultRoomName);
  expect(ranked.disabled).toBe(true);
  // A typed name is the player's and stays through the kinds.
  name.value = 'Evening';
  card.offerRanked(true);
  expect(name.value).toBe('Evening');
  card.dispose();
});

describe('the region of a new room', () => {
  function cardAt(first: Parameters<typeof regionsAt>[0]) {
    const regions = regionsAt(first);
    const create = vi.fn(async (_room: NewRoom) => undefined);
    const card = createRoomCard(create, regions.pings);
    document.body.append(card.element);
    card.offerRegions(true);
    const options = () => [...card.element.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const option = (id: string): HTMLInputElement => {
      const found = options().find(({ value }) => value === id);
      if (found === undefined) throw new Error(`no region ${id}`);
      return found;
    };
    const chosen = () => options().find(({ checked }) => checked)?.value;
    const made = async (): Promise<NewRoom | undefined> => {
      create.mockClear();
      card.element.requestSubmit();
      await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
      return create.mock.calls[0]?.[0];
    };
    return { ...regions, card, option, chosen, made };
  }

  it('is the one with the lowest ping, followed until the player chooses', async () => {
    const { card, measure, option, chosen, made } = cardAt({});
    expect(chosen()).toBeUndefined();
    expect((await made())?.region).toBeNull();
    measure({ eu: 304, na: 212 });
    expect(chosen()).toBe('na');
    measure({ eu: 304, na: 212, ap: 48 });
    expect((await made())?.region).toEqual(AP);
    option('eu').click();
    measure({ eu: 310, na: 20, ap: 47 });
    expect(chosen()).toBe('eu');
    expect((await made())?.region).toEqual(EU);
    card.dispose();
  });

  it('is never one that does not answer, and the chosen one again once it does', async () => {
    const { card, measure, option, chosen, made } = cardAt({ eu: 23, na: null, ap: 269 });
    expect(option('na').disabled).toBe(true);
    expect(option('na').closest('label')?.textContent).toContain(messages().network.pingUnavailable);
    option('na').click();
    expect(chosen()).toBe('eu');
    option('ap').click();
    expect((await made())?.region).toEqual(AP);
    measure({ eu: 23, na: 126, ap: null });
    expect(chosen()).toBe('eu');
    expect((await made())?.region).toEqual(EU);
    measure({ eu: 23, na: 126, ap: 269 });
    expect(chosen()).toBe('ap');
    card.dispose();
  });

  it("is not asked for on a server of one's own", async () => {
    const { card, listeners, made } = cardAt({ eu: 304, na: 20, ap: 48 });
    expect((await made())?.region).toEqual(NA);
    card.offerRegions(false);
    expect(card.element.querySelector<HTMLElement>('[role="radiogroup"]')?.hidden).toBe(true);
    expect((await made())?.region).toBeNull();
    card.dispose();
    expect(listeners.size).toBe(0);
  });
});
