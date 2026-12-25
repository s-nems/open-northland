// @vitest-environment jsdom

import { mapItem } from '@open-northland/content/map-source/listing';
import { MAP_TYPE } from '@open-northland/data';
import { formatClockTime, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { PROTOCOL_VERSION, type RoomView } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../../content/test/support/catalog-maps.js';
import { BAN_CONFIRM_MS } from '../../../../../src/entries/main-menu/network/room/ban-member.js';
import {
  mountNetworkRoom,
  type NetworkRoomDeps,
} from '../../../../../src/entries/main-menu/network/room/index.js';

const mounted: Array<ReturnType<typeof mountNetworkRoom>> = [];
afterEach(() => {
  for (const room of mounted.splice(0)) room.dispose();
  document.body.replaceChildren();
});

function lobby(): RoomView {
  return {
    id: 'test',
    creator: 'Astrid',
    mapRevision: 0,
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
  const onChangeMap = vi.fn();
  const room = mountNetworkRoom({
    client,
    mapPreview,
    ...(mapSlots === undefined ? {} : { mapSlots }),
    copy: messages().networkRoom,
    regionLine: () => 'Region: Europe',
    onLeave: vi.fn(),
    onChangeMap,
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
  return { room, client, button, onChangeMap };
}

describe('multiplayer entry', () => {
  it('gives the seats of a changed map their own modes and nations, and tells the room', () => {
    const { room } = mount();
    const view = lobby();
    const seat = { player: 0, claimable: true, color: 0, nick: null, ready: false } as const;
    const VIKING = 1;
    const modes = () =>
      [
        ...room.element.querySelectorAll('.network-room__seat select, .network-room__seat [role="option"]'),
      ].map((option) => option.textContent);
    room.update({ ...view, seats: [{ ...seat, mode: 'idle', offers: ['idle'] }] }, true);
    expect(room.element.querySelector('.lobby-tribe')).toBeNull();
    const before = modes();
    room.notice('about the map before');
    room.update(
      {
        ...view,
        mapRevision: 1,
        seats: [
          { ...seat, mode: 'computer', offers: ['computer', 'absent'], authoredTribe: VIKING, tribe: VIKING },
        ],
      },
      true,
    );
    expect(room.element.querySelectorAll('.network-room__seat')).toHaveLength(1);
    expect(room.element.querySelector('.lobby-tribe')).not.toBeNull();
    expect(modes()).not.toEqual(before);
    expect(room.element.querySelector('.network-room__chat-log')?.textContent).toContain(
      messages().networkRoom.mapChanged,
    );
    expect(room.element.textContent).not.toContain('about the map before');
  });

  it('lets the host change the map, once at a time and never while starting, and tells a guest who may', () => {
    const { room, client, button, onChangeMap } = mount();
    const copy = messages().networkRoom;
    const view = lobby();
    room.update(view, true);
    const change = button(copy.changeMap);
    change.click();
    expect(onChangeMap).toHaveBeenCalledOnce();
    room.showMapChange(true);
    expect(change.disabled).toBe(true);
    expect(change.textContent).toBe(copy.changingMap);
    // The host observes alone and passes every check, so only the change holds the start.
    button(copy.start).click();
    expect(client.start).not.toHaveBeenCalled();
    // The seats go with the map, so nobody is moved about on them.
    const take = button(copy.takeSeat);
    expect(take.disabled).toBe(true);
    room.showMapChange(false);
    expect(take.disabled).toBe(false);
    expect(change.disabled).toBe(false);
    button(copy.start).click();
    expect(client.start).toHaveBeenCalledOnce();
    room.update({ ...view, state: 'running' }, true);
    expect(change.hidden).toBe(true);
    room.update({ ...view, creator: 'Bjorn' }, true);
    expect(change.hidden).toBe(true);
    expect(room.element.textContent).toContain(formatMessage(copy.hostPicksMap, { nick: 'Bjorn' }));
  });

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
});
