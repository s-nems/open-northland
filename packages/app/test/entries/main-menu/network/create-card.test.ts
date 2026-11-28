// @vitest-environment jsdom
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { mapItem } from '../../../../src/entries/main-menu/map-select/model.js';
import { type CreateChoice, createRoomCard } from '../../../../src/entries/main-menu/network/create-card.js';
import { messages } from '../../../../src/i18n/index.js';
import { TINY_FINGERPRINT } from '../../../support/catalog-maps.js';

afterEach(() => {
  document.body.replaceChildren();
});

it('locks the room with the trimmed password and leaves a blank one out', async () => {
  const create = vi.fn(async (_choice: CreateChoice) => undefined);
  const card = createRoomCard({ create, pickMap: vi.fn(), pickSave: vi.fn() });
  document.body.append(card.element);
  card.setMap(mapItem({ id: 'forest', fingerprint: TINY_FINGERPRINT, picture: false, minimap: false }));
  const password = card.element.querySelector<HTMLInputElement>('input[type="password"]');
  if (password === null) throw new Error('no password field');
  // A saved login filled in here would lock the room unseen.
  expect(password.autocomplete).toBe('new-password');
  const submit = async (typed: string): Promise<CreateChoice | undefined> => {
    password.value = typed;
    create.mockClear();
    card.element.requestSubmit();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    return create.mock.calls[0]?.[0];
  };
  expect(await submit('  sekret ')).toMatchObject({ kind: 'map', mapId: 'forest', password: 'sekret' });
  const open = await submit('   ');
  expect(open).toMatchObject({ kind: 'map', mapId: 'forest' });
  expect(open).not.toHaveProperty('password');
  card.dispose();
});

it('continues the chosen save file, and creates nothing without a save', async () => {
  const create = vi.fn(async (_choice: CreateChoice) => undefined);
  const card = createRoomCard({ create, pickMap: vi.fn(), pickSave: vi.fn() });
  document.body.append(card.element);
  const fromSave = [...card.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().network.fromSave,
  );
  fromSave?.click();
  const submit = card.element.querySelector<HTMLButtonElement>('button[type="submit"]');
  card.setSave(null);
  expect(submit?.disabled).toBe(true);
  const bytes = new Uint8Array([1, 2, 3]);
  card.setSave({ kind: 'file', name: 'raid.json.gz', bytes });
  expect(card.element.textContent).toContain('raid');
  card.element.requestSubmit();
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0]?.[0]).toMatchObject({ kind: 'save', bytes });
  card.dispose();
});

it('creates the room on the chosen mode, and on the plain map again after another map is chosen', async () => {
  // jsdom has no popover API; the dropdown's opening is a no-op.
  const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
  proto.showPopover = () => {};
  proto.hidePopover = () => {};
  onTestFinished(() => {
    delete proto.showPopover;
    delete proto.hidePopover;
  });
  const create = vi.fn(async (_choice: CreateChoice) => undefined);
  const card = createRoomCard({ create, pickMap: vi.fn(), pickSave: vi.fn() });
  document.body.append(card.element);
  const entry = { fingerprint: TINY_FINGERPRINT, picture: false, minimap: false };
  const mode = mapItem(
    { ...entry, id: 'fortress_ragnarok', mode: { of: 'fortress', name: { eng: 'Ragnarök' } } },
    'eng',
  );
  const submit = async (): Promise<CreateChoice | undefined> => {
    create.mockClear();
    card.element.requestSubmit();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    return create.mock.calls[0]?.[0];
  };
  card.setMap({ ...mapItem({ ...entry, id: 'fortress' }), modes: [mode] });
  expect(await submit()).toMatchObject({ kind: 'map', mapId: 'fortress' });
  const ragnarok = [...card.element.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent === 'Ragnarök',
  );
  ragnarok?.click();
  expect(await submit()).toMatchObject({ kind: 'map', mapId: 'fortress_ragnarok' });
  card.setMap(mapItem({ ...entry, id: 'forest' }));
  expect(card.element.querySelector('[role="option"]')).toBeNull();
  expect(await submit()).toMatchObject({ kind: 'map', mapId: 'forest' });
  card.dispose();
});
