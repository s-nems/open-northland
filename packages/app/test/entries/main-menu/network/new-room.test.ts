// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type NewRoom, newRoomDialog } from '../../../../src/entries/main-menu/network/new-room.js';
import { AP, EU, NA, regionsAt } from './server/support.js';

const NOWHERE = regionsAt({}).pings;

afterEach(() => {
  document.body.replaceChildren();
});

/** The dialog of a new room, open for an ordinary one. */
function opened({
  pings = NOWHERE,
  create = vi.fn(async (_room: NewRoom) => undefined),
  regions = false,
} = {}) {
  const offers = { ranked: true, regions };
  const failed = vi.fn();
  const dialog = newRoomDialog({
    anchor: document.body,
    create,
    tell: vi.fn(),
    failed,
    pings,
    offersRanked: () => offers.ranked,
    offersRegions: () => offers.regions,
    closed: vi.fn(),
  });
  dialog.open(false);
  const element = document.querySelector<HTMLElement>('.network-new-room');
  const form = element?.querySelector('form');
  if (element == null || form == null) throw new Error('no dialog');
  const [ordinary, ranked] = element.querySelectorAll<HTMLInputElement>('.network-kinds input');
  const [name, password] = element.querySelectorAll<HTMLInputElement>('.network-input');
  const lock = element.querySelector<HTMLButtonElement>('[role="switch"]');
  if (!ordinary || !ranked || !name || !password || !lock) throw new Error('an incomplete dialog');
  const made = async (): Promise<NewRoom | undefined> => {
    create.mockClear();
    form.requestSubmit();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    return create.mock.calls[0]?.[0];
  };
  return { dialog, offers, failed, create, element, form, ordinary, ranked, name, password, lock, made };
}
const shown = (part: Element): boolean => part.closest('[hidden]') === null;

it('locks the room with the trimmed password once the switch is on, and never with a blank one', async () => {
  const { dialog, form, create, password, lock, made } = opened();
  // A saved login filled in here would lock the room unseen.
  expect(password.autocomplete).toBe('new-password');
  const room = { name: messages().network.defaultRoomName, ranked: false, region: null };
  expect(shown(password)).toBe(false);
  expect(await made()).toEqual(room);
  lock.click();
  expect(shown(password)).toBe(true);
  password.value = '  sekret ';
  expect(await made()).toEqual({ ...room, password: 'sekret' });
  password.value = '   ';
  create.mockClear();
  form.requestSubmit();
  expect(create).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(password);
  dialog.dispose();
});

it('tells why no room was made and takes another try', async () => {
  const why = new Error('no maps here');
  const { dialog, form, failed } = opened({
    create: vi.fn(async (_room: NewRoom) => {
      throw why;
    }),
  });
  form.requestSubmit();
  await vi.waitFor(() => expect(failed).toHaveBeenCalledExactlyOnceWith(why));
  await vi.waitFor(() =>
    expect(form.querySelector<HTMLButtonElement>('.main-menu__primary')?.disabled).toBe(false),
  );
  dialog.dispose();
});

it('makes a ranked room under a name of its own while there are ranked games', async () => {
  const { dialog, offers, ordinary, ranked, name, made } = opened();
  const { defaultName } = messages().networkRanked.create;
  ranked.click();
  expect(shown(name)).toBe(false);
  expect(await made()).toEqual({ name: defaultName, ranked: true, region: null });
  // Ranked games close under the player's hands: the room is an ordinary one again.
  offers.ranked = false;
  dialog.enable(true);
  expect([ranked.disabled, ordinary.checked, shown(name)]).toEqual([true, true, true]);
  expect((await made())?.ranked).toBe(false);
  offers.ranked = true;
  dialog.enable(true);
  expect((await made())?.ranked).toBe(true);
  dialog.dispose();
});

it('keeps what the player typed for the next time', () => {
  const { dialog, name } = opened();
  name.value = 'Evening';
  dialog.close();
  dialog.open(false);
  expect(name.value).toBe('Evening');
  dialog.dispose();
});

describe('the region of a new room', () => {
  function openedAt(first: Parameters<typeof regionsAt>[0]) {
    const regions = regionsAt(first);
    const room = opened({ pings: regions.pings, regions: true });
    const options = () => [
      ...room.element.querySelectorAll<HTMLInputElement>('.network-region-choice input[type="radio"]'),
    ];
    const option = (id: string): HTMLInputElement => {
      const found = options().find(({ value }) => value === id);
      if (found === undefined) throw new Error(`no region ${id}`);
      return found;
    };
    return { ...regions, ...room, option, chosen: () => options().find(({ checked }) => checked)?.value };
  }

  it('is the one with the lowest ping, followed until the player chooses', async () => {
    const { dialog, measure, option, chosen, made } = openedAt({});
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
    dialog.dispose();
  });

  it('is never one that does not answer, and the chosen one again once it does', async () => {
    const { dialog, measure, option, chosen, made } = openedAt({ eu: 23, na: null, ap: 269 });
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
    dialog.dispose();
  });

  it("is not asked for on a server of one's own", async () => {
    const { dialog, offers, element, listeners, made } = openedAt({ eu: 304, na: 20, ap: 48 });
    expect((await made())?.region).toEqual(NA);
    offers.regions = false;
    dialog.enable(true);
    expect(element.querySelector<HTMLElement>('.network-region-choice')?.hidden).toBe(true);
    expect((await made())?.region).toBeNull();
    dialog.dispose();
    expect(listeners.size).toBe(0);
  });
});
