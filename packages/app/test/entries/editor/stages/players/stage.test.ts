// @vitest-environment jsdom

import { mapLobbySlots } from '@open-northland/data';
import { type LoweringRows, lowerScript, MetaDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../../../../editor/test/fixtures/players.js';
import type { PlayerChoices } from '../../../../../src/entries/editor/stages/players/choices.js';
import {
  createPlayersStage,
  type PlayersStage,
} from '../../../../../src/entries/editor/stages/players/stage.js';
import { authoredVacantMode, vacantOffers } from '../../../../../src/entries/main-menu/lobby/roster-state.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const ROWS: LoweringRows = {
  tribes: [
    { typeId: 1, id: 'viking' },
    { typeId: 2, id: 'frank' },
  ],
};
const NAMES: Readonly<Record<string, string>> = { viking: 'Wiking', frank: 'Frank' };
const CHOICES: PlayerChoices = {
  tribes: ['viking', 'frank'].map((slug) => ({ slug, name: NAMES[slug] ?? slug })),
  bansOf: () => ({ job: [], house: [], good: [] }),
  buildingsOf: () => [],
  isHeadquarters: () => false,
  name: (_, slug) => NAMES[slug],
  stance: (stance) => stance,
};

interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: PlayersStage;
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
  const stage = createPlayersStage({
    words,
    model,
    history,
    choices: CHOICES,
    toast: () => {},
    openStage: () => {},
    openRule: () => {},
    centreOn: () => {},
    undo: () => history.undo(),
  });
  document.body.append(stage.element);
  return { words, model, history, stage };
}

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

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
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
    history.undo();
    stage.travelled();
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
});
