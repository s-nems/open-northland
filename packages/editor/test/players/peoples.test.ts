import { mapLobbySlots } from '@open-northland/data';
import { type LoweringRows, lowerScript, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { seatControl, setControl } from '../../src/players/control.js';
import { monsterTest, setPeople } from '../../src/players/peoples.js';
import { PEOPLE } from '../fixtures/people.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';

const TRIBES = [
  { typeId: 1, id: 'viking', kind: 'civilization' },
  { typeId: 5, id: 'weresnake', kind: 'monster' },
];
const ROWS: LoweringRows = { tribes: TRIBES };
const content = { isMonster: monsterTest(TRIBES), people: PEOPLE };
const seatOne = (script: ScriptDocument) => script.seats[1] as ScriptDocument['seats'][number];
const twoSeats = (fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')], ...fields });

describe('setPeople', () => {
  it('hands a room seat turned monster to the map plan, which no person may take', () => {
    const room = setControl(twoSeats(), 'skirmish', 1, 'room').script;
    const change = setPeople(room, 'skirmish', 1, 'weresnake', content);
    expect([change.toPlan, seatControl(change.script, seatOne(change.script))]).toEqual([true, 'mapAi']);
    const slot = mapLobbySlots(lowerScript(change.script, ROWS).script).find((row) => row.player === 1);
    expect([slot?.claimable, slot?.tribeId]).toEqual([false, 5]);
  });

  it('keeps a plan the seat holds, a closed seat closed, and a civilization’s control as it was', () => {
    const planned = setPeople(twoSeats({ computer: [heldPlan(1)] }), 'scenario', 1, 'weresnake', content);
    expect(planned.script.computer).toEqual([heldPlan(1)]);
    const closed = setControl(twoSeats(), 'scenario', 1, 'closed').script;
    const stays = setPeople(closed, 'scenario', 1, 'weresnake', content);
    expect([stays.toPlan, seatControl(stays.script, seatOne(stays.script))]).toEqual([false, 'closed']);
    const person = setPeople(twoSeats(), 'scenario', 0, 'viking', content);
    expect(person.toPlan).toBe(false);
  });
});
