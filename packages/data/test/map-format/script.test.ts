import { describe, expect, it } from 'vitest';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import { ScriptDocument } from '../../src/map-format/script.js';
import { computerSeat } from './computer-seat.js';
import { reversed } from './reversed.js';

const header = { document: 'script', format: 1, map: 'magiczny_las' } as const;
const emptyStart = { papers: [], permissions: [], weather: [] };

/** A new map's script: one empty folder and nothing else. */
function blank(fields: object = {}) {
  return {
    header,
    seats: [],
    relations: [],
    relationLocks: [],
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    units: [],
    families: [],
    start: emptyStart,
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
    unparsed: [],
    ...fields,
  };
}

const rule = {
  id: 'r0',
  label: 'Plaża',
  active: true,
  visible: true,
  goalText: 't0',
  require: 'all',
  conditions: [{ area: 'a2', people: 'g3', kind: 'peopleInArea' }],
  actions: [
    {
      kind: 'spawnPeople',
      seat: 3,
      tribe: 'viking',
      job: 'soldier',
      point: 'p1',
      people: 'g3',
      behaviour: 0,
      count: 8,
    },
    { kind: 'setGateOpen', seat: 3, point: 'p1', open: false },
  ],
  repeat: true,
};

const script = blank({
  seats: [
    { seat: 3, type: 'computer', tribe: 'frank', colour: 'red', name: 't12' },
    { seat: 0, type: 'human', tribe: 'viking', colour: 'blue', neverDies: true },
  ],
  lobby: {
    offers: [
      { seat: 3, allowed: ['none', 'computer', 'human'] },
      { seat: 0, allowed: ['human'] },
    ],
    hidden: [5, 2],
    fixedColours: true,
    unparsed: [],
  },
  goals: [{ kind: 'inhabitants', count: 200, soldiers: false }, { kind: 'wonByMission' }],
  relations: [
    { from: 3, to: 0, stance: 'enemy' },
    { from: 0, to: 3, stance: 'enemy' },
  ],
  relationLocks: [
    { kind: 'noFirstSeenMessage', a: 0, b: 3 },
    { kind: 'hide', a: 1, b: 3 },
    { kind: 'hide', a: 0, b: 3 },
  ],
  places: [
    { id: 'a2', kind: 'area', hx: 120, hy: 88, range: 10, label: 'Plaża' },
    { id: 'p1', kind: 'point', hx: 64, hy: 40 },
    { id: 'sq1', kind: 'square', hx: 200, hy: 200, half: 30 },
  ],
  groups: [
    { id: 'g3', kind: 'people', number: 200, label: 'Bjarni', name: 't7', palettes: ['bjarni'] },
    {
      id: 'g4',
      kind: 'buildings',
      number: 5,
      trades: [{ give: 'wood', giveAmount: 10, take: 'stone', takeAmount: 5 }],
    },
  ],
  signals: [{ id: 'sg4', slot: 4 }],
  tributes: [{ id: 'tr0', slot: 0, label: 'Danina' }],
  units: [
    {
      id: 'u1',
      kind: 'building',
      hx: 60,
      hy: 40,
      seat: 0,
      house: 'HQ viking',
      level: 0,
      stock: [{ good: 'wood', count: 30 }],
    },
    {
      id: 'u2',
      kind: 'person',
      hx: 62,
      hy: 42,
      seat: 0,
      tribe: 'viking',
      job: 'woodcutter',
      group: 'g3',
      behaviour: 4,
      work: 'u1',
      experience: [{ track: 'fight', amount: 5 }],
    },
    { id: 'u3', kind: 'animal', hx: 90, hy: 90, seat: 'wild', species: 'wolf' },
    { id: 'u4', kind: 'vehicle', hx: 70, hy: 30, seat: 3, tribe: 'frank', vehicle: 'ship' },
    { id: 'u5', kind: 'signpost', hx: 66, hy: 44, seat: 0 },
    { id: 'u6', kind: 'person', hx: 64, hy: 42, seat: 0, tribe: 'viking', job: 'woman' },
  ],
  families: [{ kind: 'marry', woman: 'u6', man: 'u2' }],
  start: {
    papers: [{ seat: 0, kind: 'placeHouse', house: 'tower' }],
    permissions: [{ seat: 0, tribe: 'viking', kind: 'job', name: 'druid', allowed: false }],
    weather: [{ weather: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 50, hy: 50 }, density: 10000 }],
  },
  folders: [{ id: 'f1', rules: [rule] }],
  computer: [computerSeat(3), computerSeat(1)],
  modules: { deathDrops: { withheldSeats: [3] } },
  unparsed: [{ section: 'misc_startpositions', key: 'startposition', values: ['0', '64', '40'] }],
});

const accepts = (document: object) => ScriptDocument.safeParse(document).success;

describe('script document', () => {
  it('writes equal scripts as equal bytes, its keys in declared order and other lists as authored', () => {
    const text = writeMapDocument(ScriptDocument, ScriptDocument.parse(script));
    expect(writeMapDocument(ScriptDocument, ScriptDocument.parse(reversed(script)))).toBe(text);
    expect(text).toContain('"conditions":[{"kind":"peopleInArea","people":"g3","area":"a2"}]');
    expect(text).toContain(
      '"places":[{"id":"a2","kind":"area","hx":120,"hy":88,"range":10,"label":"Plaża"},',
    );
    expect(text).toContain('"groups":[{"id":"g3","kind":"people","number":200,"label":"Bjarni","name":"t7",');
    expect(text).toContain('"units":[{"id":"u1","kind":"building","hx":60,"hy":40,"seat":0,');
  });

  it('parses a set in one order whatever order it was written in', () => {
    const text = writeMapDocument(ScriptDocument, ScriptDocument.parse(script));
    expect(text).toContain('"seats":[{"seat":0,"type":"human"');
    expect(text).toContain(
      '"offers":[{"seat":0,"allowed":["human"]},{"seat":3,"allowed":["human","computer","none"]}],"hidden":[2,5]',
    );
    expect(text).toContain(
      '"relations":[{"from":0,"to":3,"stance":"enemy"},{"from":3,"to":0,"stance":"enemy"}]',
    );
    expect(text).toContain(
      '"relationLocks":[{"kind":"hide","a":0,"b":3},{"kind":"hide","a":1,"b":3},{"kind":"noFirstSeenMessage","a":0,"b":3}]',
    );
    expect(text.indexOf('{"seat":1,"allDisabled"')).toBeLessThan(text.indexOf('{"seat":3,"allDisabled"'));
  });

  it('holds at least one folder', () => {
    expect(accepts(blank())).toBe(true);
    expect(accepts(blank({ folders: [] }))).toBe(false);
  });

  it('leaves an optional list or a neutral value out instead of writing it empty or neutral', () => {
    expect(accepts(blank({ goals: [] }))).toBe(false);
    expect(accepts(blank({ groups: [{ id: 'g1', kind: 'people', number: 1, palettes: [] }] }))).toBe(false);
    expect(accepts(blank({ folders: [{ id: 'f1', rules: [{ ...rule, unparsed: [] }] }] }))).toBe(false);
    const person = { id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, tribe: 'viking', job: 'carrier' };
    expect(accepts(blank({ units: [{ ...person, behaviour: 1 }] }))).toBe(true);
    expect(accepts(blank({ units: [{ ...person, behaviour: 0 }] }))).toBe(false);
    const trained = (amount: number) => ({ ...person, experience: [{ track: 'smith_general', amount }] });
    expect(accepts(blank({ units: [trained(1)] }))).toBe(true);
    expect(accepts(blank({ units: [trained(0)] }))).toBe(false);
  });

  it('dresses a seat in any colour the game draws, and refuses a name it has not', () => {
    const seat = (colour: string) => blank({ seats: [{ seat: 0, type: 'human', tribe: 'viking', colour }] });
    expect(accepts(seat('lavender'))).toBe(true);
    expect(accepts(seat('mauve'))).toBe(false);
  });

  it('relates two different seats, and locks a pair with its lower seat first', () => {
    expect(accepts(blank({ relations: [{ from: 2, to: 2, stance: 'friend' }] }))).toBe(false);
    expect(accepts(blank({ relationLocks: [{ kind: 'hide', a: 3, b: 0 }] }))).toBe(false);
    expect(accepts(blank({ relationLocks: [{ kind: 'hide', a: 3, b: 3 }] }))).toBe(false);
  });

  it('owns animals by a seat or wild, every other unit by a seat', () => {
    const unit = (kind: string, fields: object) =>
      blank({ units: [{ id: 'u1', kind, hx: 4, hy: 4, seat: 'wild', ...fields }] });
    expect(accepts(unit('animal', { species: 'wolf' }))).toBe(true);
    expect(accepts(unit('building', { house: 'HQ viking', level: 0 }))).toBe(false);
    expect(accepts(unit('person', { tribe: 'viking', job: 'carrier' }))).toBe(false);
    expect(accepts(unit('vehicle', { tribe: 'viking', vehicle: 'cart' }))).toBe(false);
    expect(accepts(unit('signpost', {}))).toBe(false);
  });

  it('names a person by his people and trade, or marks a man of no people without them', () => {
    const person = (fields: object) =>
      blank({ units: [{ id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, ...fields }] });
    expect(accepts(person({ noPeople: true }))).toBe(true);
    expect(accepts(person({ noPeople: true, tribe: 'viking' }))).toBe(false);
    expect(accepts(person({ noPeople: true, job: 'carrier' }))).toBe(false);
    expect(accepts(person({ tribe: 'viking' }))).toBe(false);
  });

  it("holds the IR's modules without versions, naming texts by text id", () => {
    const gear = {
      seats: [1],
      steps: [{ atSeconds: 60, notice: { title: 't9' }, grants: [{ goods: ['sword'] }] }],
    };
    expect(accepts(blank({ modules: { gearSchedule: gear } }))).toBe(true);
    expect(accepts(blank({ modules: { deathDrops: { version: 1, withheldSeats: [1] } } }))).toBe(false);
    const numbered = { ...gear, steps: [{ ...gear.steps[0], notice: { title: 9 } }] };
    expect(accepts(blank({ modules: { gearSchedule: numbered } }))).toBe(false);
  });
});
