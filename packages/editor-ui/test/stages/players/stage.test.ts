// @vitest-environment jsdom

import { MAP_PLAYER_SLOTS, PLAYER_COLOR_NAMES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  DETAIL_TAB,
  drawn,
  HQ,
  HQ_WOOD_SLOT,
  lastToastActions,
  MONSTER,
  openDetailTab,
  openPlayersStage,
  PRESS,
  pick,
  seatFacts,
  selectSeat,
  selectWholeMap,
  shown,
  usePlayersStageDom,
} from '../../support/players-stage.js';

usePlayersStageDom();

/** What waits to be put right on the whole map, as „Cała mapa” says it. */
const status = () => document.querySelector<HTMLElement>('.editor-players__status');

describe('the Players stage', () => {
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
    expect([seatFacts(1), model.main.script.seats[1]?.tribe]).toEqual(['Wężołak · AI mapy', MONSTER]);
    expect(model.main.script.start.bans).toEqual([{ ...bans[0], tribe: 'viking' }]);
    expect(
      document.querySelector('.editor-players__identity .editor-players__notice')?.textContent,
    ).not.toMatch(/zakaz/);
    const labels = document.querySelectorAll(
      '[data-key="seat.1.control"] ~ [role="listbox"] .on-res-select-option-label',
    );
    expect([...labels].map((label) => label.textContent)).toEqual(['AI mapy', 'Zamknięte']);

    // Its people has no building a paper could put up.
    openDetailTab(DETAIL_TAB.start);
    pick('papers.add', 'Umieść budynek…');
    expect(model.main.script.start.papers).toEqual([]);
    expect(
      document.querySelector('.editor-players__block .editor-fieldnote:not([hidden])')?.textContent,
    ).toBe('plemię Wężołak nie ma takiego budynku');
  });

  it('a new team with a player reads back as one team in both rows of the list', async () => {
    const { model } = await openPlayersStage(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow')] },
      'skirmish',
    );
    selectSeat(0);
    pick('seat.0.team', 'nowa drużyna z: gracz 2');
    await drawn();
    expect([shown('seat.0.team'), seatFacts(0), seatFacts(1), seatFacts(2)]).toEqual([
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

  it('a scenario keeps one person: a second says whom it turned over, with Cofnij, and none is a standing line', async () => {
    const { toasts } = await openPlayersStage(
      { seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    selectSeat(1);
    pick('seat.1.control', 'Człowiek');
    await drawn();
    expect([seatFacts(0), toasts.at(-1)]).toEqual([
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

  it('a name refused as the author goes to another player is not said under that player', async () => {
    await openPlayersStage({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] }, 'skirmish');
    selectSeat(0);
    const name = control('seat.0.name') as HTMLInputElement;
    name.focus();
    name.value = '   ';
    // The press on the other row takes the keyboard out of the field, which commits it, then selects.
    name.dispatchEvent(new Event('change'));
    control('seat.1.number')?.focus();
    selectSeat(1);
    const note = document.querySelector<HTMLElement>('.editor-players__identity .editor-fieldnote');
    expect([control('seat.1.name'), note?.hidden]).toEqual([name, true]);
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
});
