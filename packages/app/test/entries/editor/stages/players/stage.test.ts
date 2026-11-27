// @vitest-environment jsdom

import { mapLobbySlots } from '@open-northland/data';
import { type LoweringRows, lowerScript, MetaDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { GROUND_FACT, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../../../../editor/test/fixtures/players.js';
import { siegeScript } from '../../../../../../editor/test/fixtures/siege.js';
import type { StartGhost } from '../../../../../src/entries/editor/marks/starts.js';
import type { BannerPick, MapPick } from '../../../../../src/entries/editor/shell/armed.js';
import type { ToastAction } from '../../../../../src/entries/editor/shell/toast.js';
import type { PlayerChoices } from '../../../../../src/entries/editor/stages/players/choices.js';
import type { PlayersMap } from '../../../../../src/entries/editor/stages/players/context.js';
import {
  createPlayersStage,
  type PlayersStage,
} from '../../../../../src/entries/editor/stages/players/stage.js';
import { authoredVacantMode, vacantOffers } from '../../../../../src/entries/main-menu/lobby/roster-state.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { fakeMap, NO_CHOICES, STORED_NAMES } from '../../../../support/rules-stage.js';

const ROWS: LoweringRows = {
  tribes: [
    { typeId: 1, id: 'viking' },
    { typeId: 2, id: 'frank' },
  ],
};
const NAMES: Readonly<Record<string, string>> = {
  viking: 'Wiking',
  frank: 'Frank',
  woman: 'Kobieta',
  headquarters: 'Kwatera główna',
};
/** The headquarters every tribe of the fixture stands its start as: one node, walls and margin alike. */
const HQ = 'hq';
const CHOICES: PlayerChoices = {
  tribes: ['viking', 'frank'].map((slug) => ({ slug, name: NAMES[slug] ?? slug })),
  bansOf: () => ({ job: [], house: [], good: [] }),
  buildingsOf: () => [],
  isHeadquarters: (house) => house === HQ,
  houses: { headquarters: () => ({ house: HQ, level: 0 }), forTribe: (house, level) => ({ house, level }) },
  houseType: (house) => (house === HQ ? { building: 'headquarters', typeId: 1, tribe: 1 } : undefined),
  houseOfType: () => undefined,
  footprint: (_house, _level, at) => ({ kept: [at], walls: [at], grass: [] }),
  people: [{ slug: 'woman', name: 'Kobieta' }],
  goods: [{ slug: 'wood', name: 'Drewno' }],
  name: (_, slug) => NAMES[slug],
  stance: (stance) => stance,
};
/** The fixture's world: a 200 x 200 lattice open everywhere, with nothing on it. */
const WORLD_NODES = 200;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
const HEXES: NodeFactsAnswer = {
  width: WORLD_NODES,
  height: WORLD_NODES,
  facts: new Uint8Array(WORLD_NODES * WORLD_NODES).fill(OPEN),
  taken: new Uint32Array(0),
  takerEntities: new Int32Array(0),
  takerLandscapes: new Int32Array(0),
  ground: new Uint8Array(WORLD_NODES * WORLD_NODES).fill(
    GROUND_FACT.walk | GROUND_FACT.build | GROUND_FACT.plant,
  ),
};

interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: PlayersStage;
  /** The toasts the stage showed, each with its actions' labels. */
  readonly toasts: { readonly text: string; readonly action: string | undefined }[];
  /** How many times the stage opened Reguły on the rules to fill in. */
  readonly unfilledOpened: { count: number };
  /** The map's picks the stage armed, the last one armed now while `armed` holds. */
  readonly picks: MapPick[];
  readonly armed: { current: BannerPick | null };
  readonly ghosts: (StartGhost | null)[];
  /** The nodes the stage brought into view. */
  readonly revealed: { readonly hx: number; readonly hy: number }[];
}

async function open(
  fields: Readonly<Record<string, unknown>>,
  kind: 'skirmish' | 'scenario',
): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { map } = openedFixture();
  const meta = MetaDocument.parse({ ...map.meta, kind });
  const model = openMapModel({ ...map, meta, main: { ...map.main, script: playersScript(fields) } });
  const history = createHistory();
  const toasts: { text: string; action: string | undefined }[] = [];
  const unfilledOpened = { count: 0 };
  const picks: MapPick[] = [];
  const armed: { current: BannerPick | null } = { current: null };
  const ghosts: (StartGhost | null)[] = [];
  const revealed: { hx: number; hy: number }[] = [];
  const onMap: PlayersMap = {
    arm(pick) {
      armed.current?.cancelled();
      // The stage arms the map with banner picks alone.
      armed.current = pick.tool === true ? null : pick;
      picks.push(pick);
    },
    cancel() {
      const ending = armed.current;
      armed.current = null;
      ending?.cancelled();
    },
    world: () => ({
      hexes: HEXES,
      snapshot: { tick: 0, entities: [], events: [] },
      hexNames: {
        thing: () => null,
        kind: () => 'other',
        ground: () => 'Łąka',
        material: () => 'meadow green',
        ownerColour: () => 'czerwony',
        unitName: (kind: string) => (kind === 'animal' ? 'Wilk' : null),
      },
    }),
    starts: () => {},
    ghost: (ghost) => ghosts.push(ghost),
    units: { hover: () => {}, hold: () => {}, frame: () => {}, dispose: () => {} },
    ownerColour: () => 0xff0000,
  };
  const stage = createPlayersStage({
    words,
    model,
    history,
    choices: CHOICES,
    toast(text, actions) {
      const listed = actions === undefined ? [] : 'run' in actions ? [actions] : actions;
      toasts.push({
        text,
        action: listed.length === 0 ? undefined : listed.map((each) => each.label).join(' · '),
      });
      toastActions = listed;
    },
    openUnfilled: () => {
      unfilledOpened.count += 1;
    },
    openEnding: () => {},
    openRule: () => {},
    centreOn: () => {},
    reveal: (hx, hy) => revealed.push({ hx, hy }),
    undo: () => history.undo(),
    map: onMap,
    scale: () => 1,
    goodIcons: () => {},
    ruleContent: STORED_NAMES,
    ruleChoices: NO_CHOICES,
    planMap: fakeMap(),
    frame: () => document.body,
    wide: () => {},
    togglePane: () => {},
  });
  document.body.append(stage.element);
  return { words, model, history, stage, toasts, unfilledOpened, picks, armed, ghosts, revealed };
}

/** The actions of the last toast. */
let toastActions: readonly ToastAction[] = [];
const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const control = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`);
/** Picks the choice of the dropdown `key` whose label starts with `label`. */
function pick(key: string, label: string): void {
  const option = [
    ...document.querySelectorAll(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`),
  ].find((node) => node.textContent?.startsWith(label));
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  click(option);
}
const shown = (key: string) => control(key)?.textContent;
/** The model's documents are drawn after the step, in a microtask. */
const drawn = () => Promise.resolve();
/** A plain press on the map, without Alt. */
const PRESS = { alt: false, clientX: 0, clientY: 0 };

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  // jsdom has no modal dialogs: the asking dialogs open and close as the browser's do.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the Players stage', () => {
  it('writes each control so the lobby shows the seat as the format says', async () => {
    const twoSeats = { seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')] };
    // The lobby column of FORMAT.md "Seats and the lobby": a seat a person may take that the computer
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
      const { model } = await open(twoSeats, kind);
      pick('seat.1.control', label);
      await drawn();
      // „AI mapy” opens the seat's plan; the list shows the control once the author goes back to it.
      if (label === 'AI mapy') {
        expect(document.querySelector('.editor-plan:not([hidden])')).not.toBeNull();
        document.querySelector<HTMLButtonElement>('[data-focus="plan.back"]')?.click();
      }
      const slot = mapLobbySlots(lowerScript(model.main.script, ROWS).script).find((row) => row.player === 1);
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

  it('a new team with a player reads back as one team in both rows', async () => {
    const { model } = await open(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow')] },
      'skirmish',
    );
    pick('seat.0.team', 'nowa drużyna z: gracz 2');
    await drawn();
    expect([shown('seat.0.team'), shown('seat.1.team'), shown('seat.2.team')]).toEqual([
      'Drużyna 1',
      'bez drużyny',
      'Drużyna 1',
    ]);
    expect(model.main.script.relations.filter((row) => row.stance === 'friend')).toEqual([
      { from: 0, to: 2, stance: 'friend' },
      { from: 2, to: 0, stance: 'friend' },
    ]);
  });

  it('an undo opens the tab it changed and hands the keyboard to the control', async () => {
    const { history, stage } = await open({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] }, 'skirmish');
    click(document.querySelectorAll('.editor-players .on-tab')[2] as Element);
    pick('room.oreYield', '×5');
    await drawn();
    click(document.querySelectorAll('.editor-players .on-tab')[0] as Element);
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    expect(document.querySelector('.editor-players .on-tab[aria-selected="true"]')?.textContent).toBe(
      'Ustawienia pokoju',
    );
    expect(document.activeElement).toBe(control('room.oreYield'));
  });

  it('a converted map with sixteen seats and a tribe the game lacks draws, that tribe named as stored and open to a civilization', async () => {
    const seats = Array.from({ length: 16 }, (_, seat) => seatRow(seat, 'grey'));
    await open({ seats: [...seats.slice(1), seatRow(0, 'blue', { tribe: 'dragonkin' })] }, 'scenario');
    expect(shown('seat.0.tribe')).toBe('dragonkin (nie ma w grze)');
    expect((control('seat.0.tribe') as HTMLButtonElement).disabled).toBe(false);
    expect((control('roster.add') as HTMLButtonElement).disabled).toBe(true);
  });

  it('each control says who plays the player and what the lobby shows, the selected row in a sentence', async () => {
    await open({ seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')] }, 'scenario');
    const option = [
      ...document.querySelectorAll('[data-key="seat.1.control"] ~ [role="listbox"] [role="option"]'),
    ]
      .map((node) => node.textContent)
      .find((text) => text?.startsWith('Komputer'));
    expect(option).toContain('w lobby „AI mapy”');
    click(control('seat.1.number') as Element);
    await drawn();
    const says = document.querySelector<HTMLElement>('[data-seat="1"] .editor-seat__says');
    expect({ hidden: says?.hidden, text: says?.textContent }).toEqual({
      hidden: false,
      text: 'Nikt nie może zająć tego gracza. Gra nim komputer gry, a lobby pokazuje go jako „AI mapy”.',
    });
  });

  it('deleting a player that holds units asks first with their counts and the rules it empties, as one undo step', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 1, house: HQ, level: 0 },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 1, tribe: 'viking', job: 'woman' },
      { id: 'u3', kind: 'person', hx: 104, hy: 100, seat: 1, tribe: 'viking', job: 'woman' },
    ];
    const rule = {
      id: 'r1',
      label: 'Atak',
      active: true,
      visible: false,
      require: 'all',
      conditions: [{ op: 'PlayerDied', player: 1 }],
      actions: [],
    };
    const seats = [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red'), seatRow(2, 'yellow')];
    const { model, history, stage, toasts, unfilledOpened } = await open(
      { seats, units, folders: [{ id: 'f1', rules: [rule] }] },
      'scenario',
    );
    expect(control('roster.unfilled')?.closest('p')?.hidden).toBe(true);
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
    expect(document.querySelector('.editor-seat--gap')?.textContent).toBe(
      'Numer 1 jest wolny. Numery się nie zmieniają.',
    );
    expect(toasts.at(-1)).toEqual({
      text: 'Usunięto: gracz 1 (czerwony). Numery pozostałych graczy się nie zmieniają.',
      action: 'Cofnij · Pokaż reguły do uzupełnienia (1)',
    });
    // The keyboard goes to the next player, never to the page.
    expect(document.activeElement).toBe(control('seat.2.number'));
    // The emptied rule stays one click away: in the toast and in a standing line under the list.
    expect(control('roster.unfilled')?.closest('p')?.textContent).toBe(
      '1 reguła ma puste pole: gra nie wczyta mapy, dopóki go nie uzupełnisz. Pokaż reguły do uzupełnienia (1)',
    );
    toastActions[1]?.run();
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
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0 }];
    const { model, history, stage } = await open(
      { seats: [seatRow(0, 'blue', { type: 'human' })], units },
      'scenario',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__offers')).toBeNull();
    pick('offers.add', 'Kwatera główna');
    await drawn();
    expect(model.main.script.groups).toEqual([
      {
        id: 'g1',
        kind: 'buildings',
        number: 1,
        label: 'Kwatera główna',
        trades: [{ give: 'wood', giveAmount: 10, take: 'iron', takeAmount: 2 }],
      },
    ]);
    expect(model.main.script.units[0]).toMatchObject({ group: 'g1' });
    const block = document.querySelector('.editor-players__offers')?.closest('section');
    expect(block?.textContent).toContain('kupiec oddaje');
    expect(block?.textContent).toContain(
      'Gra handluje tylko w budynkach graczy, którymi steruje komputer. Przy sterowaniu „Człowiek” te oferty nie działają.',
    );
    expect(block?.textContent).toContain('Na mapie najwyżej 60 ofert, teraz 1.');
    click(control('offers.g1.0.remove') as Element);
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

  it("the offer that reaches the game's limit takes the keyboard to its row, never to the page", async () => {
    const offer = { give: 'wood', giveAmount: 10, take: 'iron', takeAmount: 2 };
    const groups = [
      { id: 'g1', kind: 'buildings', number: 1, trades: Array.from({ length: 59 }, () => offer) },
    ];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0, group: 'g1' },
    ];
    await open({ seats: [seatRow(0, 'blue')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    control('offers.add')?.focus();
    pick('offers.add', 'Kwatera główna');
    await drawn();
    expect((control('offers.add') as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(control('offers.g1.59.giveAmount.count'));
  });

  it('a converted map past the offers the game registers draws them, refuses another and says why', async () => {
    const offer = { give: 'wood', giveAmount: 5000, take: 'iron', takeAmount: 1 };
    const groups = [
      { id: 'g1', kind: 'buildings', number: 1, trades: Array.from({ length: 61 }, () => offer) },
    ];
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0, group: 'g1' },
    ];
    await open({ seats: [seatRow(0, 'blue')], units, groups }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelectorAll('.editor-players__offer')).toHaveLength(61);
    expect((control('offers.add') as HTMLButtonElement).disabled).toBe(true);
    const block = control('offers.add')?.closest('section')?.textContent;
    expect(block).toContain('Na mapie jest już 60 ofert: więcej gra nie zarejestruje.');
    expect(block).toContain('Na mapie jest 61 ofert, a gra rejestruje tylko pierwsze 60.');
    // An amount past the editor's bound shows as the map holds it.
    expect((control('offers.g1.0.giveAmount.count') as HTMLInputElement).value).toBe('5000');
  });

  it('deleting a raider of the siege says the add-on loses its target', async () => {
    const { model } = await open({ ...siegeScript() }, 'scenario');
    click(control('seat.4.remove') as Element);
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain(
      'Dodatek „Oblężenie” traci 1 cel, w którym ten gracz atakuje albo jest atakowany.',
    );
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(model.main.script.modules.siege?.attacks.targets).toHaveLength(1);
  });

  it('an undo under the delete question closes it and deletes nothing', async () => {
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 1, house: HQ, level: 0 }];
    const seats = [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')];
    const { model, history } = await open({ seats, units }, 'scenario');
    const name = control('seat.0.name') as HTMLInputElement;
    name.value = 'Osada';
    name.dispatchEvent(new Event('change'));
    await drawn();
    click(control('seat.1.remove') as Element);
    expect(document.querySelector('.editor-dialog')).not.toBeNull();
    history.undo();
    await drawn();
    expect(document.querySelector('.editor-dialog')).toBeNull();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 1]);
    expect(document.activeElement).toBe(control('seat.1.remove'));
  });

  it('deleting the last player a person may take asks first, saying the map will not load', async () => {
    const { model } = await open(
      { seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    click(control('seat.0.remove') as Element);
    expect(document.querySelector('.editor-dialog')?.textContent).toContain(
      'Na mapie nie zostanie żaden gracz, którym może zagrać człowiek: gra nie wczyta mapy, dopóki takiego nie dodasz.',
    );
    expect(model.main.script.seats).toHaveLength(2);
  });

  it('a player that holds nothing goes at once, and the last one leaves the question', async () => {
    const { model } = await open({ seats: [seatRow(0, 'blue')] }, 'skirmish');
    click(control('seat.0.remove') as Element);
    await drawn();
    expect(document.querySelector('.editor-dialog')).toBeNull();
    expect(model.main.script.seats).toEqual([]);
    expect(document.activeElement?.textContent).toBe('2');
  });

  it('a scenario keeps one person: a second says whom it turned over, with Cofnij, and none is a standing line', async () => {
    const { toasts } = await open(
      { seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')] },
      'scenario',
    );
    pick('seat.1.control', 'Człowiek');
    await drawn();
    expect([shown('seat.0.control'), toasts.at(-1)]).toEqual([
      'Komputer',
      {
        text: 'Gracz 0 (niebieski) ma teraz sterowanie „Komputer”: scenariusz ma jednego człowieka.',
        action: 'Cofnij',
      },
    ]);
    pick('seat.1.control', 'Zamknięte');
    await drawn();
    expect(document.querySelector('.editor-players__countline')?.textContent).toContain(
      'Żaden gracz nie ma sterowania „Człowiek”',
    );
  });

  it('a pair made friendly both ways keeps its attitudes and locks and says the team it formed', async () => {
    const seats = [0, 1, 2, 3].map((seat) =>
      seatRow(seat, ['blue', 'red', 'yellow', 'green'][seat] ?? 'grey'),
    );
    const { model } = await open({ seats }, 'scenario');
    click(document.querySelectorAll('.editor-players .on-tab')[1] as Element);
    click(control('grid.2.3') as Element);
    click(control('pair.2.3.friend') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__pair .editor-players__notice')?.textContent).toBe(
      'Nowa drużyna: gracz 2 (żółty), gracz 3 (zielony).',
    );
    expect(control('pair.2.3.neutral')).not.toBeNull();
    click(control('pair.lock.notChangeable') as Element);
    await drawn();
    expect(model.main.script.relationLocks).toEqual([{ a: 2, b: 3, kind: 'notChangeable' }]);
  });

  it('an undo and a redo of a name show in its field the keyboard stays in', async () => {
    const { history, stage } = await open({ seats: [seatRow(0, 'blue')] }, 'skirmish');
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
    const permissions = [{ seat: 0, tribe: 'viking', kind: 'job', name: 'smith', allowed: false }];
    await open({ seats: [seatRow(0, 'blue')], start: { papers: [], permissions, weather: [] } }, 'skirmish');
    const name = control('seat.0.name') as HTMLInputElement;
    name.value = '   ';
    name.dispatchEvent(new Event('change'));
    await drawn();
    expect([name.value, document.querySelector('[data-seat="0"] .editor-fieldnote')?.textContent]).toEqual([
      '',
      'Same spacje nie są nazwą. Wyczyść pole, żeby gracz nosił nazwę koloru.',
    ]);
    name.value = '  Osada  ';
    name.dispatchEvent(new Event('change'));
    await drawn();
    expect(name.value).toBe('Osada');
    pick('seat.0.tribe', 'Frank');
    await drawn();
    expect(document.querySelector('[data-seat="0"] .editor-players__notice')?.textContent).toBe(
      '1 zakaz mapy przeszedł na plemię Frank.',
    );
  });

  it('„Postaw start” follows the cursor, places the kit as one step, walks on, and refuses a start too near another', async () => {
    const { model, history, armed, ghosts, toasts, words } = await open(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')] },
      'scenario',
    );
    click(control('seat.0.place') as Element);
    expect(armed.current?.purpose).toBe('Postaw start: gracz 0 (niebieski). Kliknij miejsce na mapie.');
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
      house: HQ,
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
    const { armed } = await open({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] }, 'scenario');
    const place = control('seat.0.place') as HTMLElement;
    place.focus();
    click(place);
    // The banner's „Anuluj” held the keyboard and is gone with the armed map.
    (document.activeElement as HTMLElement).blur();
    const ending = armed.current;
    armed.current = null;
    ending?.cancelled();
    await drawn();
    expect(document.activeElement).toBe(control('seat.0.place'));
  });

  it('the arrows step a count and walk the kits, never the map', async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0 },
      { id: 'u2', kind: 'person', hx: 102, hy: 100, seat: 0, tribe: 'viking', job: 'woman' },
    ];
    const { model } = await open({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    const key = (target: Element | null, name: string) =>
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    const count = control('start.people.woman.count') as HTMLInputElement;
    count.focus();
    expect(key(count, 'ArrowUp')).toBe(false);
    await drawn();
    expect(model.main.script.units.filter((unit) => unit.kind === 'person')).toHaveLength(2);
    const modest = control('start.kit.modest') as HTMLElement;
    modest.focus();
    expect(key(modest, 'ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(control('start.kit.usual'));
  });

  it('a refusal names the unit in the way with its owner and rings its node', async () => {
    const theirs = { id: 'u1', kind: 'person', hx: 50, hy: 50, seat: 1, tribe: 'viking', job: 'woman' };
    const { armed, ghosts } = await open(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: [theirs] },
      'scenario',
    );
    click(control('seat.0.place') as Element);
    expect(armed.current?.hovering?.({ col: 50, row: 50 }, false)).toBe(
      'nie postawi tu startu: za blisko: Kobieta, gracz 1 (czerwony)',
    );
    expect(ghosts.at(-1)).toMatchObject({ refused: true, blocker: { hx: 50, hy: 50 } });
  });

  it('a refusal names an animal in the way by its species', async () => {
    const wolf = { id: 'u1', kind: 'animal', hx: 50, hy: 50, seat: 1, species: 'wolf', behaviour: 1 };
    const { armed } = await open(
      { seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: [wolf] },
      'scenario',
    );
    click(control('seat.0.place') as Element);
    expect(armed.current?.hovering?.({ col: 50, row: 50 }, false)).toBe(
      'nie postawi tu startu: za blisko: Wilk, gracz 1 (czerwony)',
    );
  });

  it('a player has a start when it has a headquarters: the chain and the count line go by it', async () => {
    // Player 1 holds a person but no headquarters.
    const person = { id: 'u1', kind: 'person', hx: 150, hy: 150, seat: 1, tribe: 'viking', job: 'woman' };
    const { armed, toasts, words } = await open(
      {
        seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red', { type: 'human' })],
        units: [person],
      },
      'skirmish',
    );
    const countLine = () => document.querySelector('.editor-players__countline')?.textContent ?? '';
    expect(countLine()).toContain('Bez miejsca startu, czyli kwatery głównej: 2 graczy.');
    expect(countLine()).toContain(words.players.count.unloadable);
    click(control('seat.0.place') as Element);
    armed.current?.picked({ col: 50, row: 50 }, 0, PRESS);
    await drawn();
    expect(armed.current?.purpose).toContain('gracz 1 (czerwony)');
    // The armed player's row carries the gold edge.
    expect(document.querySelector('.editor-seat[data-seat="1"]')?.getAttribute('aria-current')).toBe('true');
    expect(countLine()).toContain('Bez miejsca startu, czyli kwatery głównej: 1 gracz.');
    expect(countLine()).not.toContain(words.players.count.unloadable);
    armed.current?.picked({ col: 150, row: 100 }, 0, PRESS);
    await drawn();
    expect(armed.current).toBeNull();
    expect(toasts.at(-1)?.text).toBe(words.players.placing.allPlaced);
    expect(countLine()).toContain(words.players.count.started);
  });

  it("a copy over another player's start asks first with its counts, and the toast counts kits and papers apart", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0 },
      { id: 'u2', kind: 'building', hx: 150, hy: 150, seat: 1, house: HQ, level: 0 },
      { id: 'u3', kind: 'person', hx: 152, hy: 150, seat: 1, tribe: 'viking', job: 'woman' },
      { id: 'u4', kind: 'person', hx: 154, hy: 150, seat: 1, tribe: 'viking', job: 'woman' },
    ];
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow')];
    const { model, toasts } = await open({ seats, units }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    click(control('start.copy') as Element);
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain('gracz 1 (czerwony): 0 budynków poza kwaterą główną i 2 osoby.');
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

  it('the headquarters removal tells the stock that goes and the rules that count the start, linked beside the kit', async () => {
    const stock = [
      { good: 'wood', count: 100 },
      { good: 'stone', count: 26 },
    ];
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0, stock }];
    const counting = { op: 'BuildHouses', player: 0, houseType: 'house', amount: 3, buildings: 'untagged' };
    const rule = {
      id: 'r1',
      active: true,
      visible: false,
      require: 'all',
      conditions: [counting],
      actions: [],
    };
    const { model } = await open(
      { seats: [seatRow(0, 'blue')], units, folders: [{ id: 'f1', rules: [rule] }] },
      'skirmish',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    const counters =
      '1 reguła liczy jednostki tego gracza bez grupy, więc zmiana startu zmienia to, co ona liczy.';
    expect(control('start.counters.rule')?.closest('p')?.textContent).toContain(counters);
    click(control('start.buildings.0.remove') as Element);
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain('126 towarów z magazynu kwatery znika.');
    expect(asked?.textContent).toContain(counters);
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(model.main.script.units).toHaveLength(0);
  });

  it("„Przestaw” moves a start's units together by its headquarters' offset as one step, which an undo shows", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, house: HQ, level: 0 },
      { id: 'u2', kind: 'person', hx: 41, hy: 41, seat: 0, tribe: 'viking', job: 'woman' },
    ];
    const { model, history, armed, stage, revealed } = await open(
      { seats: [seatRow(0, 'blue')], units },
      'scenario',
    );
    click(control('seat.0.number') as Element);
    await drawn();
    expect(shown('start.place')).toBe('Przestaw na mapie');
    click(control('start.place') as Element);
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

  it('people and stock step by count, a typed count past the top takes the top and says so, and a kit replaces them', async () => {
    const units = [{ id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0 }];
    const { model } = await open({ seats: [seatRow(0, 'blue')], units }, 'skirmish');
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__start .editor-note')?.textContent).toBe(
      'Zestaw zmieniony ręcznie. Wybór zestawu zastąpi ludzi, budynki i zapasy.',
    );
    pick('start.people.add', 'Kobieta');
    await drawn();
    const count = control('start.people.woman.count') as HTMLInputElement;
    count.value = '150';
    count.dispatchEvent(new Event('change'));
    await drawn();
    const women = () => model.main.script.units.filter((unit) => unit.kind === 'person').length;
    expect(women()).toBe(99);
    expect(control('start.people.woman.count')?.closest('.editor-stepper__holder')?.textContent).toContain(
      'Najwyżej 99.',
    );
    pick('start.stock.add', 'Drewno');
    await drawn();
    const more = control('start.stock.wood.more') as HTMLElement;
    more.focus();
    click(more);
    await drawn();
    const stock = () => model.main.script.units.find((unit) => unit.id === 'u1');
    expect(stock()).toMatchObject({ stock: [{ good: 'wood', count: 10 }] });
    // The keyboard stays on the stepper it pressed.
    expect(document.activeElement).toBe(control('start.stock.wood.more'));
    const modest = control('start.kit.modest') as HTMLElement;
    modest.focus();
    click(modest);
    await drawn();
    // A start changed by hand is replaced only once the author says so, told what goes.
    const asked = document.querySelector('.editor-dialog');
    expect(asked?.textContent).toContain('Start ma 0 budynków poza kwaterą główną i 99 osób.');
    expect(asked?.textContent).toContain('10 towarów z magazynu kwatery zastąpią zapasy zestawu.');
    expect(women()).toBe(99);
    click(asked?.querySelector('.on-button--primary') as Element);
    await drawn();
    expect(document.activeElement).toBe(control('start.kit.modest'));
    expect(women()).toBe(10);
    expect(stock()).toMatchObject({ id: 'u1', hx: 100, hy: 100 });
    expect(document.querySelector('[data-key="start.kit"] [aria-pressed="true"]')?.textContent).toBe(
      'Skromny',
    );
  });

  it("says how many of a seat's units stay outside its start, and offers a start where there is no headquarters", async () => {
    const units = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, house: HQ, level: 0 },
      { id: 'u2', kind: 'person', hx: 42, hy: 40, seat: 0, tribe: 'viking', job: 'woman', group: 'g1' },
      { id: 'u3', kind: 'person', hx: 40, hy: 150, seat: 0, tribe: 'viking', job: 'woman' },
      { id: 'u4', kind: 'person', hx: 120, hy: 120, seat: 1, tribe: 'viking', job: 'woman' },
    ];
    const groups = [{ id: 'g1', kind: 'people', number: 1 }];
    await open({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units, groups }, 'scenario');
    click(control('seat.0.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-players__start')?.textContent).toContain(
      '2 jednostki gracza poza startem zostają na miejscu',
    );
    click(control('seat.1.number') as Element);
    await drawn();
    expect(shown('start.place')).toBe('Postaw start');
    // The player's units stay where they are, and the line says how many.
    expect(document.querySelector('.editor-players__position')?.textContent).toContain(
      'Gracz ma już 1 jednostkę, ale bez kwatery głównej nie ma startu.',
    );
    expect(shown('seat.1.place')).toBe('Postaw start');
  });
});

/** Seat 1's plan: soldiers of seat 7, which the map lacks, at slot 2; a delay at slot 4 counted from
 *  slot 2; one task defending area a1 while slot 2 holds. */
const PLANNED = {
  seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')],
  places: [{ id: 'a1', kind: 'area', hx: 20, hy: 20, range: 4, label: 'Brama' }],
  computer: [
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [
        { slot: 2, kind: 'onNumberOfSoldiers', sticky: false, count: 5, player: 7 },
        {
          slot: 4,
          kind: 'onConditionChangeDelayed',
          sticky: false,
          source: 2,
          onActivation: true,
          delayTicks: 720,
        },
      ],
      tasks: [{ kind: 'defend', priority: 10, condition: 2, area: 'a1', min: 1, max: 4 }],
      unparsed: [],
    },
  ],
};
const planLine = (list: 'conditions' | 'actions', at: number) =>
  document.querySelector(`.editor-plan [data-line="${list}:${at}:line"]`);
const planControl = (key: string) =>
  document.querySelector<HTMLElement>(`.editor-plan [data-focus="${key}"]`);

describe('the computer plan', () => {
  it("opens from a computer seat's detail, reads its lines as sentences and goes back to the seat", async () => {
    await open(PLANNED, 'scenario');
    click(control('seat.0.number') as Element);
    await drawn();
    // A person's seat has no plan to open.
    expect(control('detail.plan')?.closest('[hidden]')).not.toBeNull();
    click(control('seat.1.number') as Element);
    await drawn();
    click(control('detail.plan') as Element);
    expect(document.querySelector('.editor-plan')?.closest('[hidden]')).toBeNull();
    // The flag the line leaves off is offered beside its words.
    expect(planLine('conditions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(
      'warunek 3: gracz 7 (nie ma na mapie) ma żołnierzy: co najmniej 5 i zostaje spełniony, gdy raz był',
    );
    expect(planLine('actions', 0)?.textContent).toContain(
      'dopóki warunek 3: broń obszaru „Brama”, od 1 do 4 żołnierzy, waga 10',
    );
    click(planControl('plan.back') as Element);
    expect(document.activeElement).toBe(control('detail.plan'));
  });

  it('takes a pick as one undo step with the keyboard back on its slot, and refuses a removal a delay needs', async () => {
    const { model, history } = await open(PLANNED, 'scenario');
    const before = JSON.stringify(model.main.script);
    click(control('seat.1.number') as Element);
    await drawn();
    click(control('detail.plan') as Element);
    click(planControl('conditions:0:slot:player') as Element);
    const blue = [...document.querySelectorAll('.editor-slot-menu .editor-choices__entry')].find((entry) =>
      entry.textContent?.startsWith('gracz 0'),
    );
    click(blue as Element);
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ player: 0 });
    expect(document.activeElement).toBe(planControl('conditions:0:slot:player'));
    history.undo();
    expect(JSON.stringify(model.main.script)).toBe(before);
    await drawn();
    click(planControl('conditions:0:remove') as Element);
    expect(document.querySelector('.editor-plan .editor-fieldnote:not([hidden])')?.textContent).toBe(
      'Najpierw zmień warunki, które liczą czas od tego: warunek 5.',
    );
    expect(JSON.stringify(model.main.script)).toBe(before);
  });
});
