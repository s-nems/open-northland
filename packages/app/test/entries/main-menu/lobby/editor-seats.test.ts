// @vitest-environment jsdom

import { mapLobbySlots } from '@open-northland/data';
import { listedForMultiplayer, lowerScript } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  drawn,
  openPlayersStage,
  pick,
  ROWS,
  seatFacts,
  selectSeat,
  shown,
  usePlayersStageDom,
} from '../../../../../editor-ui/test/support/players-stage.js';
import { authoredVacantMode, vacantOffers } from '../../../../src/entries/main-menu/lobby/roster-state.js';

usePlayersStageDom();

describe("the lobby's reading of the seats the editor's Players stage writes", () => {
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
    expect([offers(), seatFacts(1), shown('seat.1.control')]).toEqual([
      ['idle', 'absent'],
      'Wiking · Człowiek lub nikt',
      'Wybiera pokój',
    ]);
    click(control('seat.1.empty') as Element);
    await drawn();
    expect([offers(), seatFacts(1), shown('seat.1.control')]).toEqual([
      ['idle'],
      'Wiking · Tylko człowiek',
      'Wybiera pokój',
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'players.steps.roomOffers', params: { seat: 1 } });
  });
});
