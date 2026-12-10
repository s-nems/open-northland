// @vitest-environment jsdom

import { MAP_PLAYER_SLOTS, mapLobbySlots, PLAYER_COLOR_NAMES } from '@open-northland/data';
import { listedForMultiplayer, lowerScript } from '@open-northland/map-format';
import { describe, expect, it, vi } from 'vitest';
import { seatRow } from '../../../../../editor/test/fixtures/players.js';
import { authoredVacantMode, vacantOffers } from '../../../../src/entries/main-menu/lobby/roster-state.js';
import {
  CART_HOUSE,
  click,
  control,
  DETAIL_TAB,
  drawn,
  FRANK_HQ,
  HQ,
  HQ_WOOD_SLOT,
  lastToastActions,
  MONSTER,
  openDetailTab,
  openPlayersStage,
  PRESS,
  pick,
  ROWS,
  selectSeat,
  selectWholeMap,
  shown,
  usePlayersStageDom,
} from '../../support/players-stage.js';

usePlayersStageDom();

/** The rows of the list that stand for a seat, „Cała mapa” and a free number's dashed row left out. */
const seatRows = () => [
  ...document.querySelectorAll<HTMLElement>('.editor-players__list .editor-seat[data-seat]'),
];
/** What the list says under the name of player `seat`: its tribe, who plays it and its team. */
const facts = (seat: number) =>
  document.querySelector(`.editor-seat[data-seat="${seat}"] .editor-seat__facts`)?.textContent;
/** What waits to be put right on the whole map, as „Cała mapa” says it. */
const status = () => document.querySelector<HTMLElement>('.editor-players__status');

describe('the Players stage', () => {
  it('lists one row per seat of the map in number order, a free number between them a dashed row', async () => {
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(3, 'green')];
    const { model } = await openPlayersStage({ seats }, 'skirmish');
    expect(seatRows().map((row) => row.dataset.seat)).toEqual(
      model.main.script.seats.map((entry) => String(entry.seat)),
    );
    expect(document.querySelectorAll('.editor-players__list .editor-seat--gap')).toHaveLength(1);
  });

  it("selecting a player shows its detail beside the list and scrolls neither, each player's tab keeping its place", async () => {
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'green')];
    await openPlayersStage({ seats }, 'skirmish');
    const scrolledIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
    const list = document.querySelector('.editor-players__list') as HTMLElement;
    const body = () =>
      document.querySelector(
        '.editor-players__detail:not([hidden]) .editor-players__detailbody',
      ) as HTMLElement;
    const heading = () =>
      document.querySelector('.editor-players__detail:not([hidden]) .editor-players__heading')?.textContent;
    // With no player selected the right column holds what belongs to all of them.
    expect([heading(), control('roster.map')?.getAttribute('aria-selected')]).toEqual(['Cała mapa', 'true']);
    list.scrollTop = 40;
    selectSeat(1);
    expect([heading(), (control('seat.1.name') as HTMLInputElement).placeholder]).toEqual([
      'Gracz 1 (czerwony)',
      'czerwony (bez nazwy)',
    ]);
    expect(control('seat.1.number')?.getAttribute('aria-selected')).toBe('true');
    body().scrollTop = 120;
    body().dispatchEvent(new Event('scroll'));
    selectSeat(2);
    expect([heading(), body().scrollTop]).toEqual(['Gracz 2 (zielony)', 0]);
    selectSeat(1);
    expect([heading(), body().scrollTop, list.scrollTop]).toEqual(['Gracz 1 (czerwony)', 120, 40]);
    expect(scrolledIntoView).not.toHaveBeenCalled();
  });

  it('the list is one tab stop: Enter moves into what is selected, and Esc comes back to its row', async () => {
    await openPlayersStage({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] }, 'skirmish');
    const press = (key: string) =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    const stops = () =>
      [...document.querySelectorAll<HTMLElement>('.editor-players__list [role="option"]')].filter(
        (row) => row.tabIndex === 0,
      );
    expect(stops()).toEqual([control('roster.map')]);
    selectSeat(1);
    expect(stops()).toEqual([control('seat.1.number')]);
    control('seat.1.number')?.focus();
    press('Enter');
    expect(document.activeElement).toBe(control('seat.1.name'));
    // Esc the detail did not need goes back to the list, and never on to the editor's menu.
    expect(press('Escape')).toBe(false);
    expect(document.activeElement).toBe(control('seat.1.number'));
  });

  it('„Dodaj gracza” adds a seat as one undo step and arms the map for its start with the usual kit', async () => {
    const { model, history, armed } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'scenario',
    );
    const opened = history.state;
    click(control('roster.add') as Element);
    await drawn();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 1, 2]);
    expect([history.stepsTo(opened), history.nextUndo?.name]).toEqual([
      1,
      { key: 'players.steps.addPlayer', params: { seat: 2 } },
    ]);
    expect(armed.current?.purpose).toContain('gracz 2');
    expect(control('start.kit.usual')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.editor-players__start')?.textContent).toContain('Kliknij na mapie…');
    expect(document.querySelector('.editor-seat[data-seat="2"]')?.getAttribute('data-armed')).toBe('true');
    history.undo();
    await drawn();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 1]);
  });

  it('writes each control so the lobby shows the seat as the format says', async () => {
    const twoSeats = { seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')] };
    // The lobby column of MAP-FORMAT.md "Seats and the lobby": a seat a person may take that the computer
    // plays when nobody does and the room may leave empty; the map's computer; the person's seat; none.
    const cases = [
      [
        'skirmish',
        'Wybiera pokój',
        { claimable: true, vacant: 'computer', offers: ['computer', 'idle', 'absent'] },
      ],
      ['skirmish', 'Komputer', { claimable: false, vacant: 'map-ai', offers: ['map-ai'] }],
      ['scenario', 'AI mapy', { claimable: false, vacant: 'map-ai', offers: ['map-ai'] }],
      ['scenario', 'Człowiek', { claimable: true, vacant: 'idle', offers: ['computer', 'idle', 'absent'] }],
      ['scenario', 'Zamknięte', { claimable: false, vacant: 'absent', offers: ['absent'] }],
    ] as const;
    for (const [kind, label, lobby] of cases) {
      const { model } = await openPlayersStage(twoSeats, kind);
      selectSeat(1);
      pick('seat.1.control', label);
      await drawn();
      // „AI mapy” is the computer with a plan: its detail opens on the plan.
      const tab = document.querySelector('.editor-players__detail .on-tab[aria-selected="true"]');
      expect({ label, tab: tab?.textContent }).toEqual({
        label,
        tab: label === 'AI mapy' ? 'Komputer' : 'Gracz',
      });
      const slot = mapLobbySlots(
        lowerScript(model.main.script, ROWS, { multiplayer: listedForMultiplayer(model.meta.listing.types) })
          .script,
      ).find((row) => row.player === 1);
      if (slot === undefined) throw new Error('seat 1 left the lobby slots');
      expect({ label, shows: shown('seat.1.control') }).toEqual({ label, shows: label });
      expect({
        label,
        claimable: slot.claimable,
        vacant: authoredVacantMode(slot),
        offers: vacantOffers(slot),
      }).toEqual({ label, ...lobby });
      document.body.replaceChildren();
    }
  });

  it('the room may be kept from giving a free seat to the computer or leaving it out, and the list says who may take it', async () => {
    const { model, history } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'skirmish',
    );
    selectSeat(1);
    pick('seat.1.control', 'Wybiera pokój');
    await drawn();
    click(control('seat.1.computer') as Element);
    await drawn();
    const offers = () => {
      const slot = mapLobbySlots(
        lowerScript(model.main.script, ROWS, { multiplayer: listedForMultiplayer(model.meta.listing.types) })
          .script,
      ).find((row) => row.player === 1);
      if (slot === undefined) throw new Error('seat 1 left the lobby slots');
      return vacantOffers(slot);
    };
    expect([offers(), facts(1), shown('seat.1.control')]).toEqual([
      ['idle', 'absent'],
      'Wiking · Człowiek lub nikt',
      'Wybiera pokój',
    ]);
    click(control('seat.1.empty') as Element);
    await drawn();
    expect([offers(), facts(1), shown('seat.1.control')]).toEqual([
      ['idle'],
      'Wiking · Tylko człowiek',
      'Wybiera pokój',
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.roomOffers', params: { seat: 1 } });
  });

  it("a monster people is offered as computer only, choosing it hands the player to the map plan, and its bans stay vikings'", async () => {
    const bans = [{ seat: 1, kind: 'profession', profession: 'smith' }];
    const { model } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')], start: { papers: [], bans, weather: [] } },
      'skirmish',
    );
    selectSeat(1);
    pick('seat.1.control', 'Wybiera pokój');
    await drawn();
    pick('seat.1.tribe', 'Wężołak');
    await drawn();
    expect([facts(1), model.main.script.seats[1]?.tribe]).toEqual(['Wężołak · AI mapy', MONSTER]);
    expect(model.main.script.start.bans).toEqual([{ ...bans[0], tribe: 'viking' }]);
    expect(
      document.querySelector('.editor-players__identity .editor-players__notice')?.textContent,
    ).not.toMatch(/zakaz/);
    const labels = document.querySelectorAll(
      '[data-key="seat.1.control"] ~ [role="listbox"] .on-res-select-option-label',
    );
    expect([...labels].map((label) => label.textContent)).toEqual(['AI mapy', 'Zamknięte']);
  });

  it('a new team with a player reads back as one team in both rows of the list', async () => {
    const { model } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow')] },
      'skirmish',
    );
    selectSeat(0);
    pick('seat.0.team', 'nowa drużyna z: gracz 2');
    await drawn();
    expect([shown('seat.0.team'), facts(0), facts(1), facts(2)]).toEqual([
      'Drużyna 1',
      'Wiking · Komputer · Drużyna 1',
      'Wiking · Komputer',
      'Wiking · Komputer · Drużyna 1',
    ]);
    expect(model.main.script.relations.filter((row) => row.stance === 'friend')).toEqual([
      { from: 0, to: 2, stance: 'friend' },
      { from: 2, to: 0, stance: 'friend' },
    ]);
  });

  it('an undo selects what it changed and hands the keyboard to the control', async () => {
    const { history, stage } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'skirmish',
    );
    pick('room.oreYield', '×5');
    await drawn();
    selectSeat(0);
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    expect(control('roster.map')?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(control('room.oreYield'));
  });

  it('draws what another stage changed once it opens, and at once while „Przebieg” holds its detail', async () => {
    const { history, stage } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'skirmish',
    );
    const before = shown('room.oreYield');
    pick('room.oreYield', '×5');
    await drawn();
    const after = shown('room.oreYield');
    stage.left();
    history.undo();
    await drawn();
    expect(shown('room.oreYield')).toBe(after);
    stage.opened();
    expect(shown('room.oreYield')).toBe(before);
    stage.left();
    // „Przebieg” takes the detail into its pane, away from the stage.
    document.body.append(stage.planHost.element);
    history.redo();
    await drawn();
    expect(shown('room.oreYield')).toBe(after);
  });

  it('the colour opens a palette of every game colour, each naming who wears it; Esc keeps the colour', async () => {
    const { stage } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'black'), seatRow(3, 'black')] },
      'skirmish',
    );
    selectSeat(1);
    const button = () => control('seat.1.colour') as HTMLButtonElement;
    const swatch = (name: string) =>
      [
        ...document.querySelectorAll<HTMLButtonElement>('.editor-colourpick__panel .editor-colours__swatch'),
      ].find((each) => each.getAttribute('aria-label')?.startsWith(name));
    click(button());
    expect(document.querySelectorAll('.editor-colourpick__panel .editor-colours__swatch')).toHaveLength(
      PLAYER_COLOR_NAMES.length,
    );
    expect(swatch('Niebieski')?.textContent).toBe('0');
    expect([swatch('Czarny')?.textContent, swatch('Czarny')?.getAttribute('aria-label')]).toEqual([
      '2+',
      'Czarny (mają go gracze 2, 3)',
    ]);
    click(swatch('Lawendowy') as Element);
    await drawn();
    expect([stage.openPopover(), document.activeElement]).toEqual([undefined, button()]);
    expect(button().getAttribute('aria-label')).toBe('Kolor gracza 1: Lawendowy');
    click(button());
    expect(stage.openPopover()).toBeDefined();
    // The shell closes the open popover on Esc, and the side's own Esc leaves it to the shell.
    expect(
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      ),
    ).toBe(true);
    stage.openPopover()?.close();
    expect([stage.openPopover(), document.activeElement]).toEqual([undefined, button()]);
    expect(button().getAttribute('aria-label')).toBe('Kolor gracza 1: Lawendowy');
  });

  it('a converted map with every seat taken and a tribe the game lacks draws, that tribe named as stored and open to a civilization', async () => {
    const seats = Array.from({ length: MAP_PLAYER_SLOTS }, (_, seat) => seatRow(seat, 'grey'));
    await openPlayersStage(
      { seats: [...seats.slice(1), seatRow(0, 'blue', { tribe: 'dragonkin' })] },
      'scenario',
    );
    selectSeat(0);
    expect(shown('seat.0.tribe')).toBe('dragonkin (nie ma w grze)');
    expect((control('seat.0.tribe') as HTMLButtonElement).disabled).toBe(false);
    expect((control('roster.add') as HTMLButtonElement).disabled).toBe(true);
  });

  it('each control says who plays the player and what the lobby shows, the chosen one in its tooltip', async () => {
    await openPlayersStage(
      { seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    selectSeat(1);
    const option = [
      ...document.querySelectorAll('[data-key="seat.1.control"] ~ [role="listbox"] [role="option"]'),
    ]
      .map((node) => node.textContent)
      .find((text) => text?.startsWith('Komputer'));
    expect(option).toContain('w lobby „AI mapy”');
    expect(control('seat.1.control')?.getAttribute('data-tip')).toBe(
      'Nikt go nie zajmie. W lobby: „AI mapy”.',
    );
  });

  it('deleting a player that holds units asks first with their counts and the rules it empties, as one undo step', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 1, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 1, profession: 'civilian', sex: 'female' },
      { id: 'u3', kind: 'person', hx: 104, hy: 100, seat: 1, profession: 'civilian', sex: 'female' },
    ];
    const rule = {
      id: 'r1',
      label: 'Atak',
      active: true,
      require: 'all',
      conditions: [{ kind: 'seatDefeated', seat: 1 }],
      actions: [],
    };
    const seats = [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red'), seatRow(2, 'yellow')];
    const { model, history, stage, toasts, unfilledOpened } = await openPlayersStage(
      { seats, units, folders: [{ id: 'f1', rules: [rule] }] },
      'scenario',
    );
    expect(control('roster.unfilled')?.hidden).toBe(true);
    selectSeat(1);
    click(control('seat.1.remove') as Element);
    const asked = document.querySelector('.editor-dialog');
    // The fixture's terrain holds a wall of player 1.
    expect(asked?.textContent).toContain(
      'Z mapy znika wszystko, co ma ten gracz: 1 budynek, 2 osoby, 1 element muru lub bramy.',
    );
    expect(asked?.textContent).toContain('Używa go 1 reguła:#1 „Atak”');
    expect(asked?.textContent).toContain('Lista reguł pokaże te reguły pod filtrem „Do uzupełnienia”.');
    expect(model.main.script.seats).toHaveLength(3);
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 2]);
    expect(model.main.script.units).toEqual([]);
    expect(document.querySelector('.editor-seat--gap')?.textContent).toBe('1: wolny numer');
    expect(toasts.at(-1)).toEqual({
      text: 'Usunięto: gracz 1 (czerwony). Numery pozostałych graczy się nie zmieniają.',
      action: 'Cofnij · Pokaż reguły do uzupełnienia (1)',
    });
    // The keyboard goes to the next player, never to the page.
    expect(document.activeElement).toBe(control('seat.2.number'));
    // The emptied rule stays one click away: in the toast and in a standing line of „Cała mapa”, which
    // the list marks.
    expect(control('roster.map')?.querySelector<HTMLElement>('.editor-seat__state')?.hidden).toBe(false);
    selectWholeMap();
    expect(status()?.textContent).toContain(
      '1 reguła ma puste pole: gra nie wczyta mapy. Pokaż reguły do uzupełnienia (1)',
    );
    lastToastActions()[1]?.run();
    click(control('roster.unfilled') as Element);
    expect(unfilledOpened.count).toBe(2);
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    await drawn();
    expect(model.main.script.units).toHaveLength(units.length);
    expect(document.activeElement).toBe(control('seat.1.number'));
  });

  it("an offer in a building of no group makes the building's own group, one undo step, and says a person's seat does not trade", async () => {
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' }];
    const { model, history, stage } = await openPlayersStage(
      { seats: [seatRow(0, 'blue', { control: 'human' })], units },
      'scenario',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__offers')).toBeNull();
    pick('offers.add', 'Kwatera główna');
    await drawn();
    expect(model.main.script.groups).toEqual([
      {
        id: 'gb1',
        kind: 'buildings',
        label: 'Kwatera główna',
        trades: [{ give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } }],
      },
    ]);
    expect(model.main.script.units[0]).toMatchObject({ group: 'gb1' });
    const block = document.querySelector('.editor-players__offers')?.closest('section');
    expect(block?.textContent).toContain('kupiec oddaje');
    expect(block?.textContent).toContain(
      'Gra handluje tylko u graczy komputera: przy sterowaniu „Człowiek” oferty nie działają.',
    );
    expect(block?.textContent).toContain('Na mapie najwyżej 60 ofert, teraz 1.');
    click(control('offers.gb1.0.remove') as Element);
    await drawn();
    expect(model.main.script.groups[0]).not.toHaveProperty('trades');
    history.undo();
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    await drawn();
    expect(model.main.script.groups).toEqual([]);
    expect(document.activeElement).toBe(control('offers.add'));
  });

  it('offers no trade at a vehicle’s house, which the game stands on the map as its vehicle', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'building', hx: 110, hy: 100, seat: 0, houseType: CART_HOUSE, set: 'viking' },
    ];
    await openPlayersStage({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    const offered = [
      ...document.querySelectorAll('[data-key="offers.add"] ~ [role="listbox"] [role="option"]'),
    ].map((option) => option.textContent);
    expect(offered).toHaveLength(2);
    expect(offered[1]?.startsWith('Kwatera główna')).toBe(true);
  });

  it("says an offer card's group holds another player's building too", async () => {
    const offer = { give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } };
    const groups = [{ id: 'gb1', kind: 'buildings', trades: [offer] }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', group: 'gb1' },
      { id: 'u2', kind: 'building', hx: 140, hy: 100, seat: 1, houseType: HQ, set: 'viking', group: 'gb1' },
    ];
    await openPlayersStage({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__offers')?.textContent).toContain(
      '1 z nich należy do innego gracza: tam te oferty też działają.',
    );
  });

  it("adds an offer from its card's own button to that card's group and hands it the keyboard", async () => {
    const offer = { give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } };
    const groups = [{ id: 'gb1', kind: 'buildings', trades: [offer] }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', group: 'gb1' },
    ];
    const { model } = await openPlayersStage({ seats: [seatRow(0, 'blue')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    click(control('offers.gb1.add') as Element);
    await drawn();
    expect(model.main.script.groups[0]).toMatchObject({ trades: [offer, offer] });
    expect(document.activeElement).toBe(control('offers.gb1.1.giveAmount.count'));
  });

  it("the offer that reaches the game's limit takes the keyboard to its row, never to the page", async () => {
    const offer = { give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } };
    const groups = [{ id: 'gb1', kind: 'buildings', trades: Array.from({ length: 59 }, () => offer) }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', group: 'gb1' },
    ];
    await openPlayersStage({ seats: [seatRow(0, 'blue')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    control('offers.add')?.focus();
    pick('offers.add', 'Kwatera główna');
    await drawn();
    expect((control('offers.add') as HTMLButtonElement).disabled).toBe(true);
    expect(control('offers.gb1.add')).toBeNull();
    expect(document.activeElement).toBe(control('offers.gb1.59.giveAmount.count'));
  });

  it('a converted map past the offers the game registers draws them, refuses another and says why', async () => {
    const offer = { give: { good: 'wood', amount: 5000 }, take: { good: 'iron', amount: 1 } };
    const groups = [{ id: 'gb1', kind: 'buildings', trades: Array.from({ length: 61 }, () => offer) }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', group: 'gb1' },
    ];
    await openPlayersStage({ seats: [seatRow(0, 'blue')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelectorAll('.editor-players__offer')).toHaveLength(61);
    expect((control('offers.add') as HTMLButtonElement).disabled).toBe(true);
    const block = control('offers.add')?.closest('section')?.textContent;
    expect(block).toContain('Na mapie jest już 60 ofert: więcej gra nie zarejestruje.');
    expect(block).toContain('Na mapie jest 61 ofert, a gra rejestruje tylko pierwsze 60.');
    // An amount past the editor's bound shows as the map holds it.
    expect((control('offers.gb1.0.giveAmount.count') as HTMLInputElement).value).toBe('5000');
  });

  it('an undo under the delete question closes it and deletes nothing', async () => {
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 1, houseType: HQ, set: 'viking' }];
    const seats = [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')];
    const { model, history } = await openPlayersStage({ seats, units }, 'scenario');
    selectSeat(0);
    const name = control('seat.0.name') as HTMLInputElement;
    name.value = 'Osada';
    name.dispatchEvent(new Event('change'));
    await drawn();
    selectSeat(1);
    click(control('seat.1.remove') as Element);
    expect(document.querySelector('.editor-dialog')).not.toBeNull();
    history.undo();
    await drawn();
    expect(document.querySelector('.editor-dialog')).toBeNull();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 1]);
    expect(document.activeElement).toBe(control('seat.1.remove'));
  });

  it('deleting the last player a person may take asks first, saying the map will not load', async () => {
    const { model } = await openPlayersStage(
      { seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    selectSeat(0);
    click(control('seat.0.remove') as Element);
    expect(document.querySelector('.editor-dialog')?.textContent).toContain(
      'Na mapie nie zostanie żaden gracz, którym może zagrać człowiek: gra nie wczyta mapy, dopóki takiego nie dodasz.',
    );
    expect(model.main.script.seats).toHaveLength(2);
  });

  it('a player that holds nothing goes at once, and the last one leaves the question', async () => {
    const { model } = await openPlayersStage({ seats: [seatRow(0, 'blue')] }, 'skirmish');
    selectSeat(0);
    click(control('seat.0.remove') as Element);
    await drawn();
    expect(document.querySelector('.editor-dialog')).toBeNull();
    expect(model.main.script.seats).toEqual([]);
    expect(document.activeElement?.textContent).toBe('2');
  });

  it('a scenario keeps one person: a second says whom it turned over, with Cofnij, and none is a standing line', async () => {
    const { toasts } = await openPlayersStage(
      { seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    selectSeat(1);
    pick('seat.1.control', 'Człowiek');
    await drawn();
    expect([facts(0), toasts.at(-1)]).toEqual([
      'Wiking · Komputer',
      {
        text: 'Gracz 0 (niebieski) ma teraz sterowanie „Komputer”: scenariusz ma jednego człowieka.',
        action: 'Cofnij',
      },
    ]);
    pick('seat.1.control', 'Zamknięte');
    await drawn();
    selectWholeMap();
    expect(status()?.textContent).toContain('Żaden gracz nie ma sterowania „Człowiek”');
  });

  it('a pair made friendly both ways keeps its attitudes and locks and says the team it formed', async () => {
    const seats = [0, 1, 2, 3].map((seat) =>
      seatRow(seat, ['blue', 'red', 'yellow', 'green'][seat] ?? 'grey'),
    );
    const { model } = await openPlayersStage({ seats }, 'scenario');
    click(control('grid.2.3') as Element);
    click(control('pair.2.3.friend') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__pair .editor-players__notice')?.textContent).toBe(
      'Nowa drużyna: gracz 2 (żółty), gracz 3 (zielony).',
    );
    expect(control('pair.2.3.neutral')).not.toBeNull();
    click(control('pair.lock.locked') as Element);
    await drawn();
    expect(model.main.script.relationFlags).toEqual([{ a: 2, b: 3, kind: 'locked' }]);
  });

  it('an undo and a redo of a name show in its field the keyboard stays in', async () => {
    const { history, stage } = await openPlayersStage({ seats: [seatRow(0, 'blue')] }, 'skirmish');
    selectSeat(0);
    const name = () => control('seat.0.name') as HTMLInputElement;
    name().focus();
    name().value = 'Osada';
    name().dispatchEvent(new Event('change'));
    await drawn();
    for (const [travel, value] of [
      [() => history.undo(), ''],
      [() => history.redo(), 'Osada'],
    ] as const) {
      const step = travel();
      if (step === null) throw new Error('no step');
      stage.travelled(step.name);
      await drawn();
      expect([document.activeElement === name(), name().value]).toEqual([true, value]);
    }
  });

  it('a name is trimmed, spaces alone are refused beside the field, and a tribe change says the bans moved', async () => {
    const bans = [{ seat: 0, kind: 'profession', profession: 'smith' }];
    await openPlayersStage(
      { seats: [seatRow(0, 'blue')], start: { papers: [], bans, weather: [] } },
      'skirmish',
    );
    selectSeat(0);
    const name = control('seat.0.name') as HTMLInputElement;
    name.value = '   ';
    name.dispatchEvent(new Event('change'));
    await drawn();
    const identity = document.querySelector('.editor-players__identity');
    expect([name.value, identity?.querySelector('.editor-fieldnote')?.textContent]).toEqual([
      '',
      'Same spacje nie są nazwą. Wyczyść pole, żeby gracz nosił nazwę koloru.',
    ]);
    name.value = '  Osada  ';
    name.dispatchEvent(new Event('change'));
    await drawn();
    expect(name.value).toBe('Osada');
    pick('seat.0.tribe', 'Frank');
    await drawn();
    expect(identity?.querySelector('.editor-players__notice')?.textContent).toBe(
      '1 zakaz mapy przeszedł na plemię Frank.',
    );
  });

  it('a kit for a player without a headquarters arms the map: it follows the cursor, places as one step, walks on, and refuses a start too near another', async () => {
    const { model, history, armed, ghosts, toasts, words } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'scenario',
    );
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    expect(control('start.kit.none')?.getAttribute('aria-pressed')).toBe('true');
    click(control('start.kit.modest') as Element);
    expect(armed.current?.purpose).toBe('Postaw start: gracz 0 (niebieski). Kliknij miejsce na mapie.');
    // The strip shows the kit the map places while it waits; „Brak” ends the wait.
    expect(control('start.kit.modest')?.getAttribute('aria-pressed')).toBe('true');
    click(control('start.kit.none') as Element);
    expect(armed.current).toBeNull();
    expect(control('start.kit.none')?.getAttribute('aria-pressed')).toBe('true');
    click(control('start.kit.usual') as Element);
    expect(armed.current?.hovering?.({ col: 50, row: 50 }, false)).toBe('stawia start: gracz 0 (niebieski)');
    expect(ghosts.at(-1)).toMatchObject({ label: 'Start: 0 niebieski · 50, 50', refused: false });
    const parts: string[] = [];
    model.listen((change) => {
      if (change.kind === 'document') parts.push(...change.parts);
    });
    armed.current?.picked({ col: 50, row: 50 }, 0, PRESS);
    await drawn();
    // A start's edit tells what reads units that they changed.
    expect(parts).toContain('units');
    expect(model.main.script.units[0]).toMatchObject({
      kind: 'building',
      houseType: HQ,
      hx: 50,
      hy: 50,
      seat: 0,
    });
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.start', params: { seat: 0 } });
    // The next player without a start is armed at once.
    expect(armed.current?.purpose).toContain('gracz 1 (czerwony)');
    const reason = 'za blisko startu, który ma gracz 0 (niebieski): mniej niż 36 hexów';
    expect(armed.current?.hovering?.({ col: 60, row: 50 }, false)).toBe(`nie postawi tu startu: ${reason}`);
    expect(ghosts.at(-1)).toMatchObject({ label: `Nie tutaj: ${reason}`, refused: true });
    const units = model.main.script.units.length;
    armed.current?.picked({ col: 60, row: 50 }, 0, PRESS);
    expect(toasts.at(-1)?.text).toBe(`Tu nie da się postawić startu: ${reason}.`);
    expect(model.main.script.units).toHaveLength(units);
    armed.current?.picked({ col: 150, row: 150 }, 0, PRESS);
    await drawn();
    expect(armed.current).toBeNull();
    expect(toasts.at(-1)?.text).toBe(words.players.placing.allPlaced);
  });

  it('the keyboard goes back to the control that armed the map once it ends', async () => {
    const { armed } = await openPlayersStage({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] }, 'scenario');
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    const place = control('start.kit.rich') as HTMLElement;
    place.focus();
    click(place);
    // The banner's „Anuluj” held the keyboard and is gone with the armed map.
    (document.activeElement as HTMLElement).blur();
    const ending = armed.current;
    armed.current = null;
    ending?.cancelled();
    await drawn();
    expect(document.activeElement).toBe(control('start.kit.rich'));
  });

  it('the arrows step a count and walk the kits, never the map', async () => {
    const stock = [{ good: 'wood', amount: 10 }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', stock },
    ];
    const { model } = await openPlayersStage({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    const key = (target: Element | null, name: string) =>
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    const count = control('start.stock.wood.count') as HTMLInputElement;
    count.focus();
    expect(key(count, 'ArrowUp')).toBe(false);
    await drawn();
    expect(model.main.script.units[0]).toMatchObject({ stock: [{ good: 'wood', amount: 15 }] });
    const modest = control('start.kit.modest') as HTMLElement;
    modest.focus();
    expect(key(modest, 'ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(control('start.kit.usual'));
  });

  it('a refusal names the unit in the way with its owner and rings its node', async () => {
    const theirs = {
      id: 'u1',
      kind: 'person',
      hx: 50,
      hy: 50,
      seat: 1,
      profession: 'civilian',
      sex: 'female',
    };
    const { armed, ghosts } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: [theirs] },
      'scenario',
    );
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    click(control('start.kit.usual') as Element);
    expect(armed.current?.hovering?.({ col: 50, row: 50 }, false)).toBe(
      'nie postawi tu startu: za blisko: Kobieta, gracz 1 (czerwony)',
    );
    expect(ghosts.at(-1)).toMatchObject({ refused: true, blocker: { hx: 50, hy: 50 } });
  });

  it('a refusal names an animal in the way by its species', async () => {
    const wolf = {
      id: 'u1',
      kind: 'animal',
      hx: 50,
      hy: 50,
      seat: 1,
      species: 'wolf',
      behavior: ['fixedPlace'],
    };
    const { armed } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: [wolf] },
      'scenario',
    );
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    click(control('start.kit.usual') as Element);
    expect(armed.current?.hovering?.({ col: 50, row: 50 }, false)).toBe(
      'nie postawi tu startu: za blisko: Wilk, gracz 1 (czerwony)',
    );
  });

  it('a player with units starts with them: the chain, the mark of the list and the line of what waits pass it by', async () => {
    // Player 1 holds a person but no headquarters, player 0 nothing.
    const person = {
      id: 'u1',
      kind: 'person',
      hx: 150,
      hy: 150,
      seat: 1,
      profession: 'civilian',
      sex: 'female',
    };
    const { armed, toasts, words } = await openPlayersStage(
      {
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { control: 'human' })],
        units: [person],
      },
      'skirmish',
    );
    const waiting = () => {
      selectWholeMap();
      return status()?.textContent ?? '';
    };
    const mark = (seat: number) =>
      document.querySelector(`.editor-seat[data-seat="${seat}"] .editor-seat__state`)?.textContent;
    // Only a person's player with no unit keeps the game from loading the map.
    expect(waiting()).toContain('1 gracz bez żadnej jednostki blokuje grę.');
    expect(waiting()).not.toContain('kwatery');
    expect([mark(0), mark(1)]).toEqual(['bez startu', '']);
    selectSeat(0);
    click(control('start.kit.usual') as Element);
    armed.current?.picked({ col: 50, row: 50 }, 0, PRESS);
    await drawn();
    expect(armed.current).toBeNull();
    expect(toasts.at(-1)?.text).toBe(words.players.placing.allPlaced);
    expect(mark(0)).toBe('');
    selectWholeMap();
    expect(status()?.hidden).toBe(true);
  });

  it("a copy over another player's start asks first with its counts, and the toast counts kits and papers apart", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'building', hx: 150, hy: 150, seat: 1, houseType: HQ, set: 'viking' },
      { id: 'u3', kind: 'person', hx: 152, hy: 150, seat: 1, profession: 'civilian', sex: 'female' },
      { id: 'u4', kind: 'person', hx: 154, hy: 150, seat: 1, profession: 'civilian', sex: 'female' },
    ];
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow')];
    const { model, toasts } = await openPlayersStage({ seats, units }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    click(control('start.copy') as Element);
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain('gracz 1 (czerwony): 2 osoby.');
    expect(model.main.script.units).toHaveLength(units.length);
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(model.main.script.units.filter((unit) => unit.seat === 1)).toHaveLength(1);
    expect(toasts.at(-1)?.text).toBe(
      'gracz 0 (niebieski): start skopiowany. Miejsca startów na mapie się nie zmieniły. ' +
        'Ludzie, budynki i zapasy trafiły do 1 gracza. ' +
        'Tylko papiery i zakazy mapy trafiły do 1 gracza bez kwatery głównej.',
    );
  });

  it('shows what the start holds read only, with no add control, and its link selects the headquarters in Obiekty', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 0, profession: 'civilian', sex: 'female' },
      { id: 'u3', kind: 'person', hx: 104, hy: 100, seat: 0, profession: 'civilian', sex: 'female' },
    ];
    const { unitsOpened } = await openPlayersStage({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    const holds = document.querySelector('.editor-players__holds');
    expect([...(holds?.children ?? [])].map((node) => node.textContent)).toEqual([
      'Ludzie 2',
      'Kobieta ×2',
      'Budynki 1',
      'Kwatera główna ×1',
    ]);
    for (const gone of ['start.people.add', 'start.buildings.add', 'start.people.woman.count'])
      expect(control(gone)).toBeNull();
    expect(document.querySelector('.editor-players__start .editor-players__remove')).toBeNull();
    // The stock stays editable here.
    expect(control('start.stock.add')).not.toBeNull();
    click(control('start.objects') as Element);
    expect(unitsOpened).toEqual(['u1']);
  });

  it('the rules that count the start are linked beside the kit', async () => {
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' }];
    const counting = { kind: 'buildingCount', seat: 0, houseType: 'house', count: 3, into: 'none' };
    const rule = {
      id: 'r1',
      active: true,
      require: 'all',
      conditions: [counting],
      actions: [],
    };
    await openPlayersStage(
      { seats: [seatRow(0, 'blue')], units, folders: [{ id: 'f1', rules: [rule] }] },
      'skirmish',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(control('start.counters.rule')?.closest('p')?.textContent).toContain(
      '1 reguła liczy jednostki tego gracza bez grupy, więc zmiana startu zmienia to, co ona liczy.',
    );
  });

  it("„Przestaw” moves a start's units together by its headquarters' offset as one step, which an undo shows", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'person', hx: 41, hy: 41, seat: 0, profession: 'civilian', sex: 'female' },
    ];
    const { model, history, armed, stage, revealed, placesShown } = await openPlayersStage(
      { seats: [seatRow(0, 'blue')], units },
      'scenario',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(shown('start.move')).toBe('Przestaw');
    expect(document.querySelector('.editor-players__position')?.textContent).toContain(
      'Kwatera główna: 40, 40',
    );
    // „Pokaż na mapie” beside the position only moves the view.
    click(control('start.show') as Element);
    expect([placesShown, history.nextUndo]).toEqual([[{ kind: 'node', hx: 40, hy: 40 }], null]);
    click(control('start.move') as Element);
    armed.current?.picked({ col: 60, row: 42 }, 0, PRESS);
    await drawn();
    expect(model.main.script.units.map(({ hx, hy }) => [hx, hy])).toEqual([
      [60, 42],
      [61, 43],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.moveStart', params: { seat: 0 } });
    // An undo of the move brings the start back into view where it stood.
    const step = history.nextUndo;
    history.undo();
    await drawn();
    if (step !== null) stage.travelled(step.name);
    expect(revealed.at(-1)).toEqual({ hx: 40, hy: 40 });
  });

  it('the stock steps by count, a typed count past the top takes the top and says so, and a kit replaces it', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 0, profession: 'civilian', sex: 'female' },
      { id: 'u3', kind: 'person', hx: 104, hy: 100, seat: 0, profession: 'civilian', sex: 'female' },
    ];
    const { model } = await openPlayersStage({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    expect(document.querySelector('.editor-players__start .editor-note')?.textContent).toBe(
      'Zmieniony ręcznie. Wybór zestawu zastąpi ludzi, budynki i zapasy.',
    );
    pick('start.stock.add', 'Drewno');
    await drawn();
    const more = control('start.stock.wood.more') as HTMLElement;
    more.focus();
    click(more);
    await drawn();
    const stock = () => model.main.script.units.find((unit) => unit.id === 'u1');
    expect(stock()).toMatchObject({ stock: [{ good: 'wood', amount: 10 }] });
    // The keyboard stays on the stepper it pressed.
    expect(document.activeElement).toBe(control('start.stock.wood.more'));
    const count = control('start.stock.wood.count') as HTMLInputElement;
    count.value = '1500';
    count.dispatchEvent(new Event('change'));
    await drawn();
    expect(stock()).toMatchObject({ stock: [{ good: 'wood', amount: HQ_WOOD_SLOT }] });
    expect(control('start.stock.wood.count')?.closest('.editor-stepper__holder')?.textContent).toContain(
      `Najwyżej ${HQ_WOOD_SLOT}.`,
    );
    const women = () => model.main.script.units.filter((unit) => unit.kind === 'person').length;
    const modest = control('start.kit.modest') as HTMLElement;
    modest.focus();
    click(modest);
    await drawn();
    // A start changed by hand is replaced only once the author says so, told what goes.
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain('Start ma 2 osoby.');
    expect(asked?.textContent).toContain(
      `${HQ_WOOD_SLOT} towarów z magazynu kwatery zastąpią zapasy zestawu.`,
    );
    expect(women()).toBe(2);
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(document.activeElement).toBe(control('start.kit.modest'));
    expect(women()).toBe(10);
    expect(stock()).toMatchObject({ id: 'u1', hx: 100, hy: 100 });
    expect(document.querySelector('[data-key="start.kit"] [aria-pressed="true"]')?.textContent).toBe(
      'Skromny',
    );
  });

  it('the strip shows what the map holds, a foreign headquarters included, whose kit changes as any other', async () => {
    const woman = (id: string, hx: number, seat: number) =>
      ({ id, kind: 'person', hx, hy: 100, seat, profession: 'civilian', sex: 'female' }) as const;
    const units = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 1, houseType: HQ, set: 'viking' },
      { id: 'u2', kind: 'building', hx: 100, hy: 100, seat: 2, houseType: HQ, set: 'viking' },
      woman('u3', 102, 2),
      { id: 'u4', kind: 'building', hx: 160, hy: 160, seat: 3, houseType: FRANK_HQ, set: 'viking' },
    ];
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'green'), seatRow(3, 'yellow')];
    const { model } = await openPlayersStage({ seats, units: [...units, woman('u5', 20, 0)] }, 'skirmish');
    const pressed = () => document.querySelector('[data-key="start.kit"] [aria-pressed="true"]')?.textContent;
    const note = () => document.querySelector('.editor-players__start .editor-note')?.textContent;
    selectSeat(0);
    expect([pressed(), note()]).toEqual(['Brak', 'Gracz zaczyna z tym, co ma na mapie.']);
    selectSeat(1);
    expect([pressed(), note()]).toEqual(['Sama kwatera', 'Kwatera główna bez ludzi i zapasów.']);
    selectSeat(2);
    expect([pressed(), note()]).toEqual([
      undefined,
      'Zmieniony ręcznie. Wybór zestawu zastąpi ludzi, budynki i zapasy.',
    ]);
    // Another people's headquarters is the start, named with its people, and takes a kit.
    selectSeat(3);
    expect(document.querySelector('.editor-players__position')?.textContent).toContain(
      'Kwatera główna (Frank): 160, 160',
    );
    expect(pressed()).toBe('Sama kwatera');
    click(control('start.kit.modest') as Element);
    await drawn();
    expect(pressed()).toBe('Skromny');
    expect(model.main.script.units.find((unit) => unit.id === 'u4')).toMatchObject({ houseType: FRANK_HQ });
  });

  it('„Sama kwatera” empties a kit’s start to its headquarters, and places one alone for a player without', async () => {
    const { model, armed, history } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'skirmish',
    );
    selectSeat(0);
    click(control('start.kit.rich') as Element);
    armed.current?.picked({ col: 50, row: 50 }, 0, PRESS);
    await drawn();
    const own = () => model.main.script.units.filter((unit) => unit.seat === 0);
    expect(own().length).toBeGreaterThan(1);
    selectSeat(0);
    // A kit's start gives way to another kit at once.
    click(control('start.kit.bare') as Element);
    await drawn();
    expect(document.querySelector('.editor-dialog')).toBeNull();
    expect(own()).toEqual([
      { id: expect.any(String), kind: 'building', seat: 0, houseType: HQ, set: 'viking', hx: 50, hy: 50 },
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.kit', params: { seat: 0 } });
    selectSeat(1);
    click(control('start.kit.bare') as Element);
    armed.current?.picked({ col: 150, row: 150 }, 0, PRESS);
    await drawn();
    expect(model.main.script.units.filter((unit) => unit.seat === 1)).toEqual([
      { id: expect.any(String), kind: 'building', seat: 1, houseType: HQ, set: 'viking', hx: 150, hy: 150 },
    ]);
  });

  it('„Brak” asks what goes, takes the headquarters with its stock, keeps the people, and an undo brings it back', async () => {
    const stock = [{ good: 'wood', amount: 10 }];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking', stock },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 0, profession: 'civilian', sex: 'female' },
    ];
    const { model, history, stage } = await openPlayersStage(
      { seats: [seatRow(0, 'blue')], units },
      'skirmish',
    );
    selectSeat(0);
    openDetailTab(DETAIL_TAB.start);
    const none = () => control('start.kit.none') as HTMLElement;
    none().focus();
    click(none());
    const asked = () => document.querySelector('.editor-dialog');
    expect(asked()?.textContent).toContain('Usunąć kwaterę główną?');
    expect(asked()?.textContent).toContain('Kwatera główna zniknie z mapy. W magazynie znika 10 towarów.');
    expect(asked()?.textContent).toContain('Ludzie i inne budynki gracza zostają na mapie.');
    click(asked()?.querySelector('.on-button:not(.on-button--primary)') as Element);
    await drawn();
    expect(model.main.script.units).toHaveLength(2);
    click(none());
    click(asked()?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u2']);
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.removeStart', params: { seat: 0 } });
    expect(none().getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(none());
    const step = history.nextUndo;
    history.undo();
    await drawn();
    if (step !== null) stage.travelled(step.name);
    expect(model.main.script.units).toEqual(units);
    // The start is back as it was, changed by hand, with the keyboard on its strip.
    expect(document.activeElement?.closest('[data-key="start.kit"]')).not.toBeNull();
  });

  it("says how many of a seat's units stay outside its start, and what a seat without a headquarters starts with", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, houseType: HQ, set: 'viking' },
      {
        id: 'u2',
        kind: 'person',
        hx: 42,
        hy: 40,
        seat: 0,
        profession: 'civilian',
        sex: 'female',
        group: 'gp1',
      },
      { id: 'u3', kind: 'person', hx: 40, hy: 150, seat: 0, profession: 'civilian', sex: 'female' },
      { id: 'u4', kind: 'person', hx: 120, hy: 120, seat: 1, profession: 'civilian', sex: 'female' },
    ];
    const groups = [{ id: 'gp1', kind: 'people' }];
    const { unitsOpened, placesShown } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red', { control: 'human' })], units, groups },
      'scenario',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__start')?.textContent).toContain(
      'Poza startem: 2 jednostki; start ich nie rusza.',
    );
    click(control('seat.1.number') as Element);
    await drawn();
    // Its units are its start: where the first of them stands, what they are, and no warning.
    expect(control('start.kit.none')?.getAttribute('aria-pressed')).toBe('true');
    expect(control('start.move')).toBeNull();
    expect(document.querySelector('.editor-players__position')?.textContent).toContain(
      'Start bez kwatery: 120, 120',
    );
    click(control('start.show') as Element);
    expect(placesShown).toEqual([{ kind: 'node', hx: 120, hy: 120 }]);
    const holds = document.querySelector('.editor-players__start .editor-players__holds');
    expect([...(holds?.children ?? [])].map((node) => node.textContent)).toEqual([
      'Ludzie 1',
      'Kobieta ×1',
      'Budynki 0',
      'brak',
    ]);
    click(control('start.objects') as Element);
    expect(unitsOpened).toEqual(['u4']);
    // Stock lives in a building: the tab offers none and says where it is set.
    expect(control('start.stock.add')).toBeNull();
    expect(document.querySelector('.editor-players__start')?.textContent).toContain(
      'Zapasy leżą w budynkach: ustawisz je w Obiektach.',
    );
    expect(document.querySelector('.editor-seat[data-seat="1"] .editor-seat__state')?.textContent).toBe('');
    expect(control('start.copy')?.hasAttribute('disabled')).toBe(true);
  });

  it("a person's player without a unit says the fix, and the game's refusal opens it on its kits", async () => {
    const seats = [
      seatRow(0, 'blue', { control: 'human' }),
      seatRow(1, 'red'),
      seatRow(2, 'purple', { control: 'human', neverDies: true }),
    ];
    const { stage } = await openPlayersStage({ seats, units: [] }, 'scenario');
    const mark = (seat: number) =>
      document.querySelector(`.editor-seat[data-seat="${seat}"] .editor-seat__state`)?.textContent;
    expect([mark(0), mark(1), mark(2)]).toEqual(['bez startu', '', '']);
    stage.openSeat(0, 'start');
    await drawn();
    expect(document.querySelector('.editor-players__position')?.textContent).toContain(
      'Gracz bez jednostek: gra nie wczyta mapy. Wybierz zestaw.',
    );
    expect(document.activeElement?.getAttribute('data-key')).toBe('start.kit.none');
    // A computer's player without a unit loads, and so does a person's that never dies: its line says
    // only where it stands.
    for (const seat of [1, 2]) {
      stage.openSeat(seat, 'start');
      await drawn();
      expect(document.querySelector('.editor-players__position')?.textContent).toContain(
        'Bez miejsca na mapie.',
      );
    }
  });
});
