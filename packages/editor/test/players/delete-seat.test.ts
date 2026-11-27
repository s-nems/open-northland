import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT, openMapModel } from '../../src/model/index.js';
import { commitSeatDeletion, deleteSeat } from '../../src/players/delete-seat.js';
import { openedFixture } from '../fixtures/map.js';
import { modulesScript } from '../fixtures/modules.js';
import { heldPlan, seatRow } from '../fixtures/players.js';
import { rulesScript } from '../fixtures/rules.js';
import { siegeScript } from '../fixtures/siege.js';
import { canonicalScript } from '../support/canonical-script.js';

type Unit = ScriptDocument['units'][number];

/** The fixture map holding `script` as its main map's script. */
function mapWith(script: ScriptDocument): MapModel {
  const model = openMapModel(openedFixture().map);
  model.setDocument(null, 'script', script, ['seats']);
  return model;
}

/** The script a seat's deletion leaves in place. */
function deleted(model: MapModel, seat: number): ScriptDocument {
  commitSeatDeletion(model, createHistory(), deleteSeat(model.main, seat));
  return model.main.script;
}

describe('deleteSeat', () => {
  it('takes the seat its units and its plan, and empties the rule fields that name it', () => {
    const model = mapWith(rulesScript());
    const edit = deleteSeat(model.main, 1);
    expect(edit.lost).toMatchObject({
      units: { building: 1, person: 1, animal: 0, vehicle: 0, signpost: 0 },
      rules: ['r2'],
      plan: true,
    });
    expect(edit.lost.emptied.map((group) => group.id)).toEqual(['g2']);
    const next = deleted(model, 1);
    expect(next.seats.map((entry) => entry.seat)).toEqual([0, 2]);
    expect(next.units.map((unit) => unit.id)).toEqual(['u1']);
    expect(next.computer).toEqual([]);
    // The group stays for the rules that name it, with no member.
    expect(next.groups.map((group) => group.id)).toEqual(['g1', 'g2']);
    const r2 = next.folders[0]?.rules[1];
    expect(r2?.actions.slice(0, 2)).toEqual([
      { op: 'CreateTribute', tribute: 'tr1', player: 0, otherPlayer: null, text: 't1' },
      { op: 'SetExternalFlag', player: null, signal: 'sg1', flag: true },
    ]);
    // No other seat's number changes: a line naming seat 2 still does.
    expect(next.folders[0]?.rules[2]?.conditions[0]).toEqual({ op: 'PlayerDied', player: 2 });
    expect(canonicalScript(next)).toEqual(next);
  });

  it('drops its attitudes, locks, lobby rows, papers, bans, name and every link other units hold to its units', () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 4, hy: 4, seat: 1, house: 'home', level: 0 },
      { id: 'u2', kind: 'person', hx: 6, hy: 6, seat: 1, tribe: 'viking', job: 'woman' },
      { id: 'u3', kind: 'vehicle', hx: 8, hy: 8, seat: 1, tribe: 'viking', vehicle: 'handcart' },
      { id: 'u4', kind: 'signpost', hx: 10, hy: 10, seat: 1 },
      {
        id: 'u5',
        kind: 'person',
        hx: 2,
        hy: 2,
        seat: 0,
        tribe: 'viking',
        job: 'carrier',
        attachedTo: ['u1'],
        crews: { vehicle: 'u3', inside: false },
      },
    ];
    const script = ScriptDocument.parse({
      ...rulesScript(),
      seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red', { name: 't1' })],
      relations: [
        { from: 0, to: 1, stance: 'friend' },
        { from: 1, to: 0, stance: 'friend' },
      ],
      relationLocks: [{ kind: 'hide', a: 0, b: 1 }],
      lobby: { offers: [{ seat: 1, allowed: ['computer'] }], hidden: [1], fixedColours: false, unparsed: [] },
      units,
      families: [{ kind: 'marry', woman: 'u2', man: 'u5' }],
      groups: [],
      start: {
        papers: [{ seat: 1, kind: 1 }],
        permissions: [{ seat: 1, tribe: 'viking', kind: 'house', name: 'barracks', allowed: false }],
        weather: [],
      },
      folders: [{ id: 'f1', rules: [] }],
      computer: [{ ...heldPlan(0), conditions: [{ slot: 1, kind: 'onPlayerDead', player: 1 }] }],
    });
    const model = mapWith(script);
    const edit = deleteSeat(model.main, 1);
    expect(edit.lost).toMatchObject({
      units: { building: 1, person: 1, vehicle: 1, signpost: 1 },
      links: 3,
      papers: 1,
      bans: 1,
      planLines: 1,
      plan: false,
    });
    const named = model.main.strings.texts.t1;
    const next = deleted(model, 1);
    expect(next).toMatchObject({ relations: [], relationLocks: [], families: [] });
    expect(next.lobby).toMatchObject({ offers: [], hidden: [] });
    expect(next.start).toMatchObject({ papers: [], permissions: [] });
    expect(next.units).toEqual([
      { id: 'u5', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier' },
    ]);
    // The fixture's briefing page still names the seat's name, so the text stays.
    expect(model.main.strings.texts.t1).toEqual(named);
    expect(canonicalScript(next)).toEqual(next);
  });

  it("drops the seat's name where nothing else names it, and an undo puts every document back", () => {
    const script = ScriptDocument.parse({
      ...rulesScript(),
      seats: [...rulesScript().seats.slice(0, 2), seatRow(2, 'yellow', { name: 't7', shortName: 't8' })],
    });
    const model = openMapModel(openedFixture().map);
    const history = createHistory();
    model.setDocument(null, 'script', script, ['seats']);
    model.setDocument(
      null,
      'strings',
      {
        ...model.main.strings,
        texts: { ...model.main.strings.texts, t7: { pol: 'Wróg' }, t8: { pol: 'W' } },
      },
      ['texts'],
    );
    const before = { script: model.main.script, strings: model.main.strings };
    commitSeatDeletion(model, history, deleteSeat(model.main, 2));
    expect(Object.keys(model.main.strings.texts)).toEqual(['t1']);
    history.undo();
    expect(model.main.script).toBe(before.script);
    expect(model.main.strings).toEqual(before.strings);
  });

  it('drops the trade offers of a group its buildings leave without a building, and keeps a shared one', () => {
    const building = (id: `u${number}`, seat: number, group: `g${number}`): Unit => ({
      id,
      kind: 'building',
      hx: 4,
      hy: 4,
      seat,
      house: 'warehouse',
      level: 0,
      group,
    });
    const trade = { give: 'wood', giveAmount: 10, take: 'iron', takeAmount: 2 };
    const script = ScriptDocument.parse({
      ...rulesScript(),
      groups: [
        { id: 'g1', kind: 'buildings', number: 1, trades: [trade, trade] },
        { id: 'g2', kind: 'buildings', number: 2, trades: [trade] },
      ],
      units: [building('u1', 1, 'g1'), building('u2', 1, 'g2'), building('u3', 2, 'g2')],
      folders: [{ id: 'f1', rules: [] }],
      computer: [],
    });
    const model = mapWith(script);
    expect(deleteSeat(model.main, 1).lost.offers).toBe(2);
    const next = deleted(model, 1);
    expect(next.groups).toEqual([
      { id: 'g1', kind: 'buildings', number: 1 },
      { id: 'g2', kind: 'buildings', number: 2, trades: [trade] },
    ]);
  });

  it('takes the seat out of the siege, or switches the siege off with its stronghold or last target', () => {
    const target = deleted(mapWith(siegeScript()), 0);
    expect(target.modules.siege?.attacks.targets.map(({ seat, raider }) => [seat, raider])).toEqual([[1, 4]]);
    const raider = mapWith(siegeScript());
    expect(deleteSeat(raider.main, 4).lost.modules).toEqual([{ module: 'siege', off: false, count: 1 }]);
    expect(deleted(mapWith(siegeScript()), 5).modules.siege).toBeUndefined();
    const lastTarget = mapWith(target);
    expect(deleteSeat(lastTarget.main, 4).lost.modules).toEqual([{ module: 'siege', off: true, count: 1 }]);
    expect(deleted(lastTarget, 4).modules.siege).toBeUndefined();
  });

  it('leaves it out of the gear and the death drops and deletes its heroes, each add-on off with its last', () => {
    const model = mapWith(modulesScript());
    expect(deleteSeat(model.main, 2).lost.modules).toEqual([
      { module: 'gearSchedule', off: false, count: 1 },
      { module: 'heroes', off: true, count: 1 },
      { module: 'deathDrops', off: false, count: 1 },
    ]);
    const next = deleted(model, 2);
    expect(next.modules.gearSchedule?.seats).toEqual([1]);
    expect(next.modules.heroes).toBeUndefined();
    expect(next.modules.deathDrops).toEqual({ withheldSeats: [1] });
    const last = deleted(model, 1);
    expect(last.modules.gearSchedule).toBeUndefined();
    expect(last.modules.deathDrops).toBeUndefined();
    expect(canonicalScript(last)).toEqual(last);
  });

  it('takes its walls and gates off the map in the same step, which an undo puts back', () => {
    const model = mapWith(rulesScript());
    // The fixture's wall at node 20 is seat 1's.
    const wall = {
      type: model.main.terrain.lanes.objectType[20],
      owner: model.main.terrain.lanes.objectOwner[20],
    };
    expect(wall.owner).toBe(1);
    const history = createHistory();
    const edit = deleteSeat(model.main, 1);
    expect(edit.lost.objects).toBe(1);
    commitSeatDeletion(model, history, edit);
    expect(model.main.terrain.lanes.objectType[20]).toBe(NO_OBJECT);
    expect(history.nextUndo?.stage).toBe('players');
    history.undo();
    expect(model.main.script.seats.map((entry) => entry.seat)).toEqual([0, 1, 2]);
    expect({
      type: model.main.terrain.lanes.objectType[20],
      owner: model.main.terrain.lanes.objectOwner[20],
    }).toEqual(wall);
    expect(history.nextUndo).toBeNull();
  });

  it('refuses a deletion made from other documents before it takes a wall off the map', () => {
    const model = mapWith(rulesScript());
    const stale = deleteSeat(model.main, 1);
    model.setDocument(null, 'script', { ...model.main.script, relations: [] }, ['seats']);
    const wall = model.main.terrain.lanes.objectType[20];
    expect(() => commitSeatDeletion(model, createHistory(), stale)).toThrow();
    expect(model.main.terrain.lanes.objectType[20]).toBe(wall);
  });

  it("drops a converted map's start positions of the seat and says when no seat for a person is left", () => {
    const position = (seat: number) => ({
      section: 'misc_startpositions',
      key: 'startposition',
      values: [String(seat), '33', '97'],
    });
    const model = mapWith(ScriptDocument.parse({ ...rulesScript(), unparsed: [position(1), position(2)] }));
    const edit = deleteSeat(model.main, 1);
    expect(edit.lost).toMatchObject({ startPositions: 1, lastPerson: false });
    expect(deleted(model, 1).unparsed).toEqual([position(2)]);
    // Seat 0 is the only seat a person may take.
    expect(deleteSeat(model.main, 0).lost.lastPerson).toBe(true);
  });

  it('deletes nothing for a seat the roster lacks', () => {
    expect(deleteSeat(mapWith(rulesScript()).main, 9).swaps).toEqual([]);
  });
});
