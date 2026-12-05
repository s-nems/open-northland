// @vitest-environment jsdom
import { MAP_TYPE } from '@open-northland/data';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { PROTOCOL_VERSION, type RoomView } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { playerSwatchHex } from '../../../../../src/catalog/roster.js';
import { type MapSelectItem, mapItem } from '../../../../../src/entries/main-menu/map-select/model.js';
import { BAN_CONFIRM_MS } from '../../../../../src/entries/main-menu/network/room/ban-member.js';
import {
  mountNetworkRoom,
  type NetworkRoomDeps,
} from '../../../../../src/entries/main-menu/network/room/index.js';
import { formatClockTime, formatMessage, formatNumber, messages } from '../../../../../src/i18n/index.js';
import { nickColor } from '../../../../../src/net/nick-color.js';
import { STANDARD_PRESET_RULES } from '../../../../../src/view/settings/rule-presets.js';
import { encodeSharedRules } from '../../../../../src/view/settings/rule-share.js';
import { MENU_PICTURE, TINY_FINGERPRINT } from '../../../../support/catalog-maps.js';

const mounted: Array<ReturnType<typeof mountNetworkRoom>> = [];
afterEach(() => {
  for (const room of mounted.splice(0)) room.dispose();
  document.body.replaceChildren();
});

function lobby(): RoomView {
  return {
    id: 'test',
    creator: 'Astrid',
    locked: false,
    state: 'lobby',
    settings: {
      name: 'Expedition',
      world: { kind: 'map', mapId: 'test' },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      kickedSeatMode: 'idle',
    },
    seats: [
      {
        player: 0,
        mode: 'idle',
        claimable: true,
        offers: ['idle', 'computer'],
        color: 0,
        nick: null,
        ready: false,
      },
    ],
    members: [
      {
        nick: 'Astrid',
        seat: null,
        connected: true,
        compatibility: {
          content: 'a'.repeat(64),
          map: 'b'.repeat(64),
          client: 'test',
          version: 'dev',
          protocol: PROTOCOL_VERSION,
        },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}
function mount(
  mapPreview: NetworkRoomDeps['mapPreview'] = () => null,
  mapSlots?: NetworkRoomDeps['mapSlots'],
) {
  const client = {
    nick: 'Astrid',
    claimSeat: vi.fn(),
    moveMember: vi.fn(),
    banMember: vi.fn(),
    setSeat: vi.fn(),
    setSettings: vi.fn(),
    setReady: vi.fn(),
    start: vi.fn(),
    say: vi.fn(),
  };
  const room = mountNetworkRoom({
    client,
    mapPreview,
    ...(mapSlots === undefined ? {} : { mapSlots }),
    copy: messages().networkRoom,
    onLeave: vi.fn(),
    rejoin: null,
    onRetryCompatibility: vi.fn(),
    worldTitle: () => 'Test map',
  });
  mounted.push(room);
  document.body.append(room.element);
  const button = (text: string): HTMLButtonElement => {
    const result = [...room.element.querySelectorAll('button')].find((button) => button.textContent === text);
    if (result === undefined) throw new Error(`Missing button: ${text}`);
    return result;
  };
  return { room, client, button };
}

describe('multiplayer entry', () => {
  it('hides claims for scenario seats while allowing a claimable computer seat', () => {
    const { room, client, button } = mount();
    const view = lobby();
    room.update(
      { ...view, seats: view.seats.map((seat) => ({ ...seat, mode: 'computer', claimable: false })) },
      true,
    );
    const take = button(messages().networkRoom.takeSeat);
    expect(take.hidden).toBe(true);
    expect(take.disabled).toBe(true);
    take.click();
    expect(client.claimSeat).not.toHaveBeenCalled();
    room.update({ ...view, seats: view.seats.map((seat) => ({ ...seat, mode: 'computer' })) }, true);
    expect(take.hidden).toBe(false);
    expect(take.disabled).toBe(false);
    take.click();
    expect(client.claimSeat).toHaveBeenCalledWith(0);
  });

  it('offers the creator a move for every member, seated or observing', () => {
    const { room, client } = mount();
    const view = lobby();
    const [host] = view.members;
    const [open] = view.seats;
    if (host === undefined || open === undefined) throw new Error('lobby fixture lost its member or seat');
    const seated: RoomView = {
      ...view,
      seats: [
        { ...open, nick: 'Bjorn', ready: true },
        { ...open, player: 1, color: 1 },
      ],
      members: [host, { ...host, nick: 'Bjorn', seat: 0 }],
    };
    room.update(seated, true);
    const moves = [...room.element.querySelectorAll<HTMLElement>('.network-room__move')];
    const visible = moves.filter((move) => !move.hidden);
    expect(visible).toHaveLength(2);
    // jsdom lacks the popover API the menu opens with.
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
    });
    const pick = (move: HTMLElement | undefined, label: string): void => {
      move?.querySelector('button')?.click();
      const found = [...(move?.querySelectorAll('button') ?? [])].find((button) =>
        button.textContent?.startsWith(label),
      );
      if (found === undefined) throw new Error(`Missing option: ${label}`);
      found.click();
    };
    const seatTwo = `${messages().networkRoom.seat} 2`;
    pick(visible[0], seatTwo);
    expect(client.moveMember).toHaveBeenCalledWith('Bjorn', 1);
    pick(visible[1], seatTwo);
    expect(client.moveMember).toHaveBeenCalledWith('Astrid', 1);
    room.update({ ...seated, creator: 'Bjorn' }, true);
    expect(moves.filter((move) => !move.hidden)).toHaveLength(0);
  });

  it('bans another member only on a second press inside the confirm window, and only for the creator', () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { room, client } = mount();
    const view = lobby();
    const [host] = view.members;
    const [open] = view.seats;
    if (host === undefined || open === undefined) throw new Error('lobby fixture lost its member or seat');
    const seated: RoomView = {
      ...view,
      seats: [{ ...open, nick: 'Bjorn', ready: true }],
      members: [host, { ...host, nick: 'Bjorn', seat: 0 }],
    };
    room.update(seated, true);
    const copy = messages().networkRoom;
    const kicks = (): HTMLButtonElement[] => [
      ...room.element.querySelectorAll<HTMLButtonElement>('.network-room__ban:not([hidden])'),
    ];
    const [kick, ...others] = kicks();
    if (kick === undefined) throw new Error('no kick for the seated guest');
    expect(others).toHaveLength(0);
    kick.click();
    expect(kick.textContent).toBe(copy.banConfirm);
    vi.advanceTimersByTime(BAN_CONFIRM_MS);
    expect(kick.textContent).toBe(copy.banMember);
    kick.click();
    expect(client.banMember).not.toHaveBeenCalled();
    kick.click();
    expect(client.banMember).toHaveBeenCalledExactlyOnceWith('Bjorn');
    room.update({ ...seated, creator: 'Bjorn' }, true);
    expect(kicks()).toHaveLength(0);
  });
});

describe('room guidance and chat', () => {
  it('hides a transferred hidden seat even when the local listing shows it', () => {
    const slots = [
      {
        player: 0,
        type: 'human' as const,
        tribeId: 1,
        colorId: 0,
        claimable: true,
        hidden: true,
        aiAllowed: true,
        noneAllowed: true,
        hasComputerControl: true,
      },
    ];
    const stale = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      players: slots.map((slot) => ({ ...slot, hidden: false })),
    });
    for (const preview of [null, stale]) {
      const { room } = mount(
        () => preview,
        () => slots,
      );
      room.update(lobby(), true);
      expect(room.element.querySelector<HTMLElement>('.network-room__seat')?.hidden).toBe(true);
    }
  });
  it('hides authored hidden seats while keeping visible map AI reserved', () => {
    const map = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      players: [0, 1, 2].map((player) => ({
        player,
        type: player === 0 ? 'human' : 'ai',
        tribeId: 1,
        colorId: player,
        claimable: player === 0,
        hidden: player === 2,
        aiAllowed: true,
        noneAllowed: player === 0,
        hasComputerControl: player === 0,
      })),
    });
    const { room, client } = mount(() => map);
    const base = lobby();
    const view: RoomView = {
      ...base,
      seats: [
        ...base.seats,
        ...[1, 2].map((player) => ({
          player,
          mode: 'map-ai' as const,
          claimable: false,
          offers: ['map-ai'] as const,
          color: player,
          nick: null,
          ready: false,
        })),
      ],
    };
    room.update(view, true);
    const rows = [...room.element.querySelectorAll<HTMLElement>('.network-room__seat')];
    expect(rows.map((row) => row.hidden)).toEqual([false, false, true]);
    const reserved = rows[1];
    if (reserved === undefined) throw new Error('Missing visible map AI seat');
    const claim = [...reserved.querySelectorAll('button')].find(
      (button) => button.textContent === messages().networkRoom.takeSeat,
    );
    expect(claim?.hidden).toBe(true);
    expect(claim?.disabled).toBe(true);
    const modes = [
      ...reserved.querySelectorAll<HTMLButtonElement>(
        `[role="listbox"][aria-label="${messages().networkRoom.seatMode}"] [role="option"]`,
      ),
    ]
      .filter((option) => !option.disabled)
      .map((option) => option.textContent);
    expect(modes).toEqual([messages().networkRoom['map-ai']]);
    expect(view.seats).toHaveLength(3);
    expect(client.setSeat).not.toHaveBeenCalled();
  });

  it("lays the seats out in the map's teams, each titled", () => {
    const map = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      players: [0, 1, 2, 3].map((player) => ({
        player,
        type: 'human',
        tribeId: 1,
        colorId: player,
        claimable: true,
        hidden: false,
        aiAllowed: true,
        noneAllowed: true,
        hasComputerControl: true,
      })),
      // Seats 0 and 2 against 1 and 3.
      relations: [
        { a: 0, b: 1, stance: 'enemy' },
        { a: 0, b: 2, stance: 'ally' },
        { a: 0, b: 3, stance: 'enemy' },
        { a: 1, b: 2, stance: 'enemy' },
        { a: 1, b: 3, stance: 'ally' },
        { a: 2, b: 3, stance: 'enemy' },
      ],
    });
    const { room } = mount(() => map);
    const base = lobby();
    const free = base.seats[0];
    if (free === undefined) throw new Error('Missing seat');
    const view = { ...base, seats: [0, 1, 2, 3].map((player) => ({ ...free, player, color: player })) };
    room.update(view, true);
    const seats = room.element.querySelector('.network-room__seats');
    const order = [...(seats?.children ?? [])].flatMap((child) =>
      child.classList.contains('lineup-title')
        ? [child.textContent]
        : child.classList.contains('network-room__seat')
          ? [child.getAttribute('aria-label')?.split(':')[0]]
          : [],
    );
    const team = (n: number): string => formatMessage(messages().mainMenu.lineup.team, { n });
    const seat = (n: number): string => `${messages().networkRoom.seat} ${n}`;
    expect(order).toEqual([team(1), seat(1), seat(3), team(2), seat(2), seat(4)]);

    // Another view of the same room moves no row, so a focused control keeps the focus.
    const rows = [...(seats?.querySelectorAll('.network-room__seat') ?? [])];
    const take = rows[0]?.querySelector('button');
    take?.focus();
    room.update(view, true);
    expect([...(seats?.querySelectorAll('.network-room__seat') ?? [])]).toEqual(rows);
    expect(document.activeElement).toBe(take);

    // A resumed save keeps its own stances, so the map's start teams are not shown.
    room.update(
      { ...view, settings: { ...view.settings, initialSave: { fingerprint: 'd'.repeat(64), tick: 20 } } },
      true,
    );
    expect(seats?.querySelector('.lineup-title')).toBeNull();
  });

  it('shows the map faction without changing the seat', () => {
    const map = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      players: [
        {
          player: 0,
          type: 'human',
          tribeId: 1,
          colorId: 0,
          name: { eng: 'Vikings from Vinland', pol: 'Wikingowie z Vinlandu' },
          claimable: true,
          hidden: false,
          aiAllowed: true,
          noneAllowed: true,
          hasComputerControl: true,
        },
      ],
    });
    const { room, client } = mount(() => map);
    const view = lobby();
    room.update(view, true);
    expect(room.element.querySelector('.network-room__faction')?.textContent).toMatch(/Vinland/);
    expect(client.setSeat).not.toHaveBeenCalled();
  });

  it('shows successful compatibility beside the room title and keeps problems above the roster', () => {
    const { room } = mount();
    const view = lobby();
    room.update(view, true);
    const success = room.element.querySelector<HTMLElement>(
      '.network-room__heading .network-room__compatible',
    );
    const checks = room.element.querySelector<HTMLElement>('.network-room__checks');
    expect(success?.hidden).toBe(false);
    expect(success?.textContent).toBe(messages().networkRoom.compatible);
    expect(checks?.hidden).toBe(true);
    room.update(
      { ...view, members: view.members.map((member) => ({ ...member, compatibility: null })) },
      true,
    );
    expect(success?.hidden).toBe(true);
    expect(checks?.hidden).toBe(false);
    const roster = room.element.querySelector('.network-room__body');
    if (!checks || !roster) throw new Error('Missing room panels');
    expect(checks.compareDocumentPosition(roster) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
  it('shows a late map preview and preserves the chosen view across room updates', () => {
    let item: MapSelectItem | null = null;
    const { room } = mount((world) => (world.kind === 'map' ? item : null));
    const view = lobby();
    room.update(view, true);
    const card = room.element.querySelector<HTMLElement>('.network-room__map-card');
    expect(card?.hidden).toBe(true);
    item = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      picture: MENU_PICTURE,
      minimap: true,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
    });
    room.update(view, true);
    expect(card?.hidden).toBe(false);
    const image = card?.querySelector<HTMLImageElement>('img');
    expect(image?.getAttribute('src')).toBe(`/maps/test.asset-${MENU_PICTURE}.png`);
    const mapButton = [...(card?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === messages().mainMenu.mapSelect.previewViews.map,
    );
    mapButton?.click();
    expect(image?.getAttribute('src')).toBe('/maps/test.map.png');
    room.update({ ...view, seats: view.seats.map((seat) => ({ ...seat, ready: true })) }, true);
    expect(image?.getAttribute('src')).toBe('/maps/test.map.png');
    item = null;
    room.update(view, true);
    expect(card?.hidden).toBe(true);
    expect(image?.hasAttribute('src')).toBe(false);
  });
  it("shows the creator's map version beside the title in place of the member's own copy's", () => {
    let local: MapSelectItem | null = null;
    const { room } = mount(() => local);
    const header = () =>
      room.element.querySelector('.network-room__heading .network-room__muted')?.textContent;
    const cardVersion = () =>
      room.element.querySelector('.network-room__map-card .main-menu__map-version')?.textContent ?? null;
    const announced = {
      ...lobby(),
      settings: { ...lobby().settings, mapVersion: { label: '1.0', changed: false } },
    };
    room.update(announced, true);
    expect(header()).toContain('Test map 1.0');
    local = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: true,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      version: { label: '0.9', changed: true },
    });
    room.update(announced, true);
    expect(cardVersion()).toBe('1.0');
    expect(header()).toContain('Test map 1.0');
  });
  it('shows no version for a room whose map has none, even when the own copy names one', () => {
    const local = mapItem({
      id: 'test',
      fingerprint: TINY_FINGERPRINT,
      minimap: true,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      version: { label: '0.9', changed: false },
    });
    const { room } = mount(() => local);
    room.update(lobby(), true);
    expect(room.element.querySelector('.network-room__map-card .main-menu__map-version')).toBeNull();
    expect(room.element.querySelector('.network-room__heading .network-room__muted')?.textContent).toBe(
      `${messages().networkRoom.title} · test · Test map · Astrid`,
    );
  });
  it('identifies your seat and the host and distinguishes AI seats from empty ones', () => {
    const { room } = mount();
    const view = lobby();
    const base = view.seats[0];
    if (base === undefined) throw new Error('Missing seat');
    room.update(
      {
        ...view,
        seats: [
          { ...base, nick: 'Astrid', mode: 'human' },
          { ...base, player: 1, mode: 'computer' },
          { ...base, player: 2, mode: 'idle' },
        ],
        members: view.members.map((member) => ({ ...member, seat: 0 })),
      },
      true,
    );
    const own = room.element.querySelector('.network-room__seat.is-yours');
    const copy = messages().networkRoom;
    expect(own?.getAttribute('aria-label')).toContain(copy.you);
    expect(own?.querySelector<HTMLElement>('.network-room__badge--you')?.hidden).toBe(false);
    expect(own?.textContent).toContain(copy.host);
    const names = [...room.element.querySelectorAll('.network-room__seat-name')].map((el) => el.textContent);
    expect(names).toEqual(['Astrid', copy.computer, copy.empty]);
    expect(room.element.querySelector('.network-room__guidance strong')?.textContent).toContain('1');
  });

  it('uses switches for explicit rules, preserves inherited rules and disables guest editing', () => {
    const { room, client } = mount();
    const view = lobby();
    const explicit: RoomView = {
      ...view,
      settings: { ...view.settings, rules: { ...view.settings.rules, progression: true, needs: false } },
    };
    room.update(explicit, true);
    // Progression is an advanced rule: its switch stands in the window the card's entry opens.
    room.element.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const progression = room.element.querySelector<HTMLButtonElement>(
      `[role="switch"][aria-label="${messages().mainMenu.lobby.progressionLabel}"]`,
    );
    if (progression === null) throw new Error('Missing progression switch');
    expect(progression.getAttribute('aria-checked')).toBe('true');
    expect(progression.parentElement?.hidden).toBe(false);
    progression.click();
    expect(client.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ rules: expect.objectContaining({ progression: false }) }),
    );
    room.update(view, true);
    expect(progression.parentElement?.hidden).toBe(true);
    const fog = room.element.querySelector<HTMLButtonElement>(
      `[role="switch"][aria-label="${messages().mainMenu.lobby.fogOfWarLabel}"]`,
    );
    expect(fog?.parentElement?.hidden).toBe(true);
    room.update({ ...explicit, creator: 'Bjorn' }, true);
    expect(progression.disabled).toBe(true);
    // A guest reads each rule's choice as text, the one the standard game plays otherwise marked.
    const lobbyCopy = messages().mainMenu.lobby;
    expect(room.element.querySelector('.main-menu__advanced')?.classList.contains('is-readonly')).toBe(true);
    // A guest keeps the group tabs and their change counts, and of the presets bar only Copy.
    const presetsBar = room.element.querySelector<HTMLElement>('.main-menu__presets');
    const shownButtons = [...(presetsBar?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter(
      (button) => button.closest('[hidden]') === null,
    );
    expect(shownButtons.map((button) => button.getAttribute('aria-label'))).toEqual([lobbyCopy.presets.copy]);
    const settlersTab = [...room.element.querySelectorAll('[role="tab"]')].find((tab) =>
      tab.textContent?.startsWith(messages().mainMenu.lobby.advanced.settlersGroup),
    );
    expect(settlersTab?.querySelector('.main-menu__advanced-tab-count')?.textContent).toBe('1');
    expect(room.element.querySelector('.network-room__settings')?.classList.contains('is-readonly')).toBe(
      true,
    );
    const progressionRow = progression.parentElement;
    expect(progressionRow?.querySelector('.main-menu__rule-value')?.textContent).toBe(
      lobbyCopy.progressionModes.on,
    );
    expect(progressionRow?.classList.contains('is-changed')).toBe(false);
    const needsRow = room.element
      .querySelector(`[role="switch"][aria-label="${lobbyCopy.needsLabel}"]`)
      ?.closest('.main-menu__lobby-option-row');
    expect(needsRow?.classList.contains('is-changed')).toBe(true);
    // The map's own rule has no segment of its own: the guest reads the note as the row's value.
    const mapRow = room.element
      .querySelector('.main-menu__lobby-map')
      ?.closest('.main-menu__lobby-option-row');
    expect(mapRow?.querySelector('.main-menu__rule-value')?.textContent).toBe(
      messages().networkRoom.authored,
    );
    // A custom rule reads its value too, its slider and limit field hidden with the controls.
    room.update(
      {
        ...explicit,
        creator: 'Bjorn',
        settings: {
          ...explicit.settings,
          rules: { ...explicit.settings.rules, aiDamage: 200, populationLimit: 150, childGrowth: 50 },
        },
      },
      true,
    );
    const readValue = (label: string): string | null | undefined =>
      room.element
        .querySelector(`[aria-label="${label}"]`)
        ?.closest('.main-menu__lobby-option-row')
        ?.querySelector('.main-menu__rule-value')?.textContent;
    expect(readValue(lobbyCopy.custom.aiDamage.label)).toBe('200%');
    expect(readValue(lobbyCopy.custom.populationLimit.label)).toBe('150');
    const growthName = [...room.element.querySelectorAll('span')].find(
      (span) => span.textContent === lobbyCopy.custom.childGrowth.label,
    );
    expect(
      growthName?.closest('.main-menu__lobby-option-row')?.querySelector('.main-menu__rule-value')
        ?.textContent,
    ).toBe(formatMessage(lobbyCopy.custom.childGrowth.factor, { factor: formatNumber(0.5, 2) }));
  });

  it("restores the standard game in one change and leaves a rule kept at the map's own", () => {
    const { room, client } = mount();
    const view = lobby();
    room.update(
      {
        ...view,
        settings: { ...view.settings, rules: { ...view.settings.rules, needs: false, storageCapacity: 3 } },
      },
      true,
    );
    room.element.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const sent = client.setSettings.mock.calls.length;
    [...room.element.querySelectorAll<HTMLButtonElement>('.main-menu__advanced button')]
      .find((b) => b.textContent === messages().mainMenu.lobby.presets.standard)
      ?.click();
    expect(client.setSettings).toHaveBeenCalledTimes(sent + 1);
    expect(client.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        rules: expect.objectContaining({ progression: null, needs: true, storageCapacity: null }),
      }),
    );
  });

  it('sends pasted rules to the room as one settings change', async () => {
    const { room, client } = mount();
    room.update(lobby(), true);
    const shared = encodeSharedRules({ ...STANDARD_PRESET_RULES, needs: false, storageCapacity: 3 });
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => shared },
      configurable: true,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'clipboard');
    });
    room.element.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const sent = client.setSettings.mock.calls.length;
    [...room.element.querySelectorAll<HTMLButtonElement>('.main-menu__advanced button')]
      .find((b) => b.getAttribute('aria-label') === messages().mainMenu.lobby.presets.paste)
      ?.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(client.setSettings).toHaveBeenCalledTimes(sent + 1);
    expect(client.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ rules: expect.objectContaining({ needs: false, storageCapacity: 3 }) }),
    );
  });

  it('restores a rule whose switch-off the room has not acknowledged yet', () => {
    const { room, client } = mount();
    const view = lobby();
    const withRules = (rules: Partial<RoomView['settings']['rules']>): RoomView => ({
      ...view,
      settings: { ...view.settings, rules: { ...view.settings.rules, ...rules } },
    });
    room.update(withRules({ needs: true, storageCapacity: 3 }), true);
    room.element.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    room.element
      .querySelector<HTMLButtonElement>(
        `[role="switch"][aria-label="${messages().mainMenu.lobby.needsLabel}"]`,
      )
      ?.click();
    [...room.element.querySelectorAll<HTMLButtonElement>('.main-menu__advanced button')]
      .find((b) => b.textContent === messages().mainMenu.lobby.presets.standard)
      ?.click();
    // The switch-off lands, then the reset waiting behind it goes out.
    room.update(withRules({ needs: false, storageCapacity: 3 }), true);
    expect(client.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ rules: expect.objectContaining({ needs: true, storageCapacity: null }) }),
    );
  });

  it('keeps departed seats idle when hosting an existing room with AI takeover', () => {
    const { room, client } = mount();
    const view = lobby();
    room.update({ ...view, settings: { ...view.settings, kickedSeatMode: 'computer' } }, true);
    expect(client.setSettings).toHaveBeenCalledWith(expect.objectContaining({ kickedSeatMode: 'idle' }));
  });
  it('guides the host from seat selection through readiness, then handles a lost link', () => {
    const { room, client, button } = mount();
    const copy = messages().networkRoom;
    const view = lobby();
    const hint = (): string | null | undefined =>
      room.element.querySelector('.network-room__actions p')?.textContent;
    room.update(view, true);
    expect(hint()).toBe(messages().mainMenu.lobby.observerDetail);
    expect(button(copy.becomeReady).disabled).toBe(true);
    button(copy.takeSeat).click();
    expect(client.claimSeat).toHaveBeenCalledWith(0);
    const seated: RoomView = {
      ...view,
      seats: view.seats.map((seat) => ({ ...seat, mode: 'human', nick: 'Astrid' })),
      members: view.members.map((member) => ({ ...member, seat: 0 })),
    };
    room.update(seated, true);
    expect(hint()).toBe(copy.readyHint);
    button(copy.becomeReady).click();
    expect(client.setReady).toHaveBeenCalledWith(true);
    room.update({ ...seated, seats: seated.seats.map((seat) => ({ ...seat, ready: true })) }, true);
    expect(hint()).toBe(copy.hostHint);
    expect(button(copy.start).disabled).toBe(false);
    room.update(seated, false);
    expect(hint()).toBe(copy.reconnecting);
    expect(button(copy.start).disabled).toBe(true);
  });

  it('sends a trimmed message and preserves the reader position on incoming chat', () => {
    const { room, client } = mount();
    room.update(lobby(), true);
    const input = room.element.querySelector('input');
    const log = room.element.querySelector<HTMLElement>('[role="log"]');
    const form = room.element.querySelector('form');
    if (input === null || log === null || form === null) throw new Error('Missing chat controls');
    input.value = '  Hello settlers!  ';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(client.say).toHaveBeenCalledWith('Hello settlers!');
    expect(input.value).toBe('');
    Object.defineProperties(log, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } });
    log.scrollTop = 100;
    const saidAt = new Date(2026, 0, 1, 21, 47).getTime();
    room.observeChat({ from: 'Bjorn', text: '<b>Hi</b>', at: saidAt, tick: null });
    expect(log.scrollTop).toBe(100);
    expect(log.querySelector('time')?.textContent).toBe(formatClockTime(saidAt));
    expect(log.textContent).toContain('<b>Hi</b>');
    expect(log.querySelector('b')).toBeNull();
    log.scrollTop = 800;
    room.observeChat({ from: 'Bjorn', text: 'Ready?', at: 0, tick: null });
    expect(log.scrollTop).toBe(1000);
    room.update(lobby(), false);
    input.value = 'Offline';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(client.say).toHaveBeenCalledTimes(1);
  });

  it('draws a seated speaker’s nick in the seat’s colour and an observer’s in the chat’s own', () => {
    const view = lobby();
    const [astrid] = view.members;
    const [seat] = view.seats;
    if (astrid === undefined || seat === undefined) throw new Error('missing fixture member or seat');
    const { room } = mount();
    room.update(
      {
        ...view,
        members: [
          { ...astrid, seat: seat.player },
          { ...astrid, nick: 'Guest' },
        ],
      },
      true,
    );
    room.observeChat({ from: 'Astrid', text: 'gl hf', at: 0, tick: null });
    room.observeChat({ from: 'Guest', text: 'hi', at: 0, tick: null });
    // The DOM's own spelling of the colour, to compare against what it holds.
    const probe = document.createElement('b');
    probe.style.color = nickColor(playerSwatchHex(seat.color), 'dark');
    const nicks = [...room.element.querySelectorAll<HTMLElement>('[role="log"] strong')];
    expect(nicks.map((nick) => nick.style.color)).toEqual([probe.style.color, '']);
  });
});

it('always leaves one free observer row after the occupied rows', () => {
  const view = lobby();
  const first = view.members[0];
  if (first === undefined) throw new Error('missing fixture member');
  const { room, client } = mount();
  room.update(view, true);
  expect(room.element.querySelectorAll('.network-room__observer')).toHaveLength(2);
  room.update({ ...view, members: [...view.members, { ...first, nick: 'Guest' }] }, true);
  expect(room.element.querySelectorAll('.network-room__observer')).toHaveLength(3);
  room.update({ ...view, members: [{ ...first, seat: 0 }] }, true);
  const join = room.element.querySelector<HTMLButtonElement>('.network-room__observers button');
  expect(join?.disabled).toBe(false);
  join?.click();
  expect(client.claimSeat).toHaveBeenCalledWith(null);
});
