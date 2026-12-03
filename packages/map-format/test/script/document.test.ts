import { describe, expect, it } from 'vitest';
import { writeMapDocument } from '../../src/canonical.js';
import { ScriptDocument } from '../../src/script/document.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import { computerSeat } from '../computer-seat.js';
import { reversed } from '../reversed.js';

const header = { document: 'script', format: MAP_FORMAT_VERSION, map: 'magiczny_las' } as const;
const emptyStart = { papers: [], bans: [], weather: [] };

/** A new map's script: one empty folder and nothing else. */
function blank(fields: object = {}) {
  return {
    header,
    seats: [],
    victory: [],
    relations: [],
    relationFlags: [],
    start: emptyStart,
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
    units: [],
    families: [],
    ...fields,
  };
}

const rule = {
  id: 'r0',
  label: 'Plaża',
  active: true,
  visible: true,
  objective: 't0',
  require: 'all',
  conditions: [{ area: 'a2', group: 'gp200', kind: 'groupInArea' }],
  actions: [
    {
      kind: 'spawnPeople',
      seat: 3,
      figure: { tribe: 'viking', profession: 'soldier', weapon: 'sword' },
      point: 'p1',
      into: 'gp200',
      behavior: [],
      count: 8,
    },
    { kind: 'setGateOpen', seat: 3, point: 'p1', open: false },
  ],
  repeat: true,
};

const script = blank({
  seats: [
    { seat: 3, control: 'computer', tribe: 'frank', color: 'red', name: 't12' },
    { seat: 0, control: 'human', tribe: 'viking', color: 'blue', neverDies: true },
  ],
  lobby: {
    offers: [
      { seat: 3, allowed: ['none', 'computer', 'human'] },
      { seat: 0, allowed: ['human'] },
    ],
    hidden: [5, 2],
    fixedColors: true,
  },
  victory: [{ kind: 'inhabitants', count: 200 }, { kind: 'wonByRule' }],
  relations: [
    { from: 3, to: 0, stance: 'enemy' },
    { from: 0, to: 3, stance: 'enemy' },
  ],
  relationFlags: [
    { kind: 'firstMeetingSilent', a: 0, b: 3 },
    { kind: 'hidden', a: 1, b: 3 },
    { kind: 'hidden', a: 0, b: 3 },
  ],
  places: [
    { id: 'a2', kind: 'area', hx: 120, hy: 88, range: 10, label: 'Plaża' },
    { id: 'p1', kind: 'point', hx: 64, hy: 40 },
    { id: 'sq1', kind: 'square', hx: 200, hy: 200, range: 30 },
  ],
  groups: [
    { id: 'gp200', kind: 'people', label: 'Bjarni', name: 't7', palettes: ['bjarni'] },
    {
      id: 'go5',
      kind: 'buildings',
      trades: [{ give: { good: 'wood', amount: 10 }, take: { good: 'stone', amount: 5 } }],
    },
  ],
  signals: [{ id: 'sg4' }],
  tributes: [{ id: 'tr0', label: 'Danina' }],
  units: [
    {
      id: 'u1',
      kind: 'building',
      hx: 60,
      hy: 40,
      seat: 0,
      houseType: 'headquarters',
      set: 'viking',
      variant: 'ship',
      stage: 1,
      stock: [{ good: 'wood', amount: 30 }],
    },
    {
      id: 'u2',
      kind: 'person',
      hx: 62,
      hy: 42,
      seat: 0,
      profession: 'woodcutter',
      group: 'gp200',
      behavior: ['passive'],
      work: 'u1',
      experience: [{ track: 'fight', amount: 5 }],
    },
    { id: 'u3', kind: 'animal', hx: 90, hy: 90, seat: 'wild', species: 'wolf' },
    { id: 'u4', kind: 'vehicle', hx: 70, hy: 30, seat: 3, tribe: 'viking', vehicleType: 'ship' },
    { id: 'u5', kind: 'signpost', hx: 66, hy: 44, seat: 0 },
    { id: 'u6', kind: 'person', hx: 64, hy: 42, seat: 0, profession: 'civilian', sex: 'female' },
    { id: 'u7', kind: 'monster', hx: 91, hy: 90, seat: 3, species: 'werewolf', behavior: ['passive'] },
  ],
  families: [{ kind: 'couple', woman: 'u6', man: 'u2' }],
  start: {
    papers: [{ seat: 0, kind: 'placeHouse', houseType: 'tower' }],
    bans: [{ seat: 0, kind: 'profession', profession: 'druid' }],
    weather: [{ kind: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 50, hy: 50 }, density: 10000 }],
  },
  folders: [{ id: 'f1', rules: [rule] }],
  computer: [computerSeat(3), computerSeat(1)],
  modules: { deathDrops: { withheldSeats: [3] } },
});

const accepts = (document: object) => ScriptDocument.safeParse(document).success;

describe('script document', () => {
  it('writes equal scripts as equal bytes, its keys in declared order and other lists as authored', () => {
    const text = writeMapDocument(ScriptDocument, ScriptDocument.parse(script));
    expect(writeMapDocument(ScriptDocument, ScriptDocument.parse(reversed(script)))).toBe(text);
    const compact = JSON.stringify(JSON.parse(text));
    expect(compact).toContain('"conditions":[{"kind":"groupInArea","group":"gp200","area":"a2"}]');
    expect(compact).toContain(
      '"places":[{"id":"a2","kind":"area","hx":120,"hy":88,"range":10,"label":"Plaża"},',
    );
    expect(compact).toContain('"groups":[{"id":"gp200","kind":"people","label":"Bjarni","name":"t7",');
    expect(compact).toContain('"units":[{"id":"u1","kind":"building","hx":60,"hy":40,"seat":0,');
    expect(compact).toContain('"rules":[{"id":');
    expect(compact).toContain(
      '"start":{"papers":[{"seat":0,"kind":"placeHouse","houseType":"tower"}],"bans":[',
    );
  });

  it('writes identity and logic first and the placed units last', () => {
    expect(Object.keys(ScriptDocument.parse(reversed(script)))).toEqual([
      'header',
      'seats',
      'lobby',
      'victory',
      'relations',
      'relationFlags',
      'start',
      'places',
      'groups',
      'signals',
      'tributes',
      'folders',
      'computer',
      'modules',
      'units',
      'families',
    ]);
  });

  it('parses a set in one order whatever order it was written in', () => {
    const text = JSON.stringify(ScriptDocument.parse(script));
    expect(text).toContain('"seats":[{"seat":0,"control":"human"');
    expect(text).toContain(
      '"offers":[{"seat":0,"allowed":["human"]},{"seat":3,"allowed":["human","computer","none"]}],"hidden":[2,5]',
    );
    expect(text).toContain(
      '"relations":[{"from":0,"to":3,"stance":"enemy"},{"from":3,"to":0,"stance":"enemy"}]',
    );
    expect(text).toContain(
      '"relationFlags":[{"kind":"hidden","a":0,"b":3},{"kind":"hidden","a":1,"b":3},{"kind":"firstMeetingSilent","a":0,"b":3}]',
    );
    expect(text.indexOf('{"seat":1,"switchedOff"')).toBeLessThan(text.indexOf('{"seat":3,"switchedOff"'));
  });

  it('holds at least one folder', () => {
    expect(accepts(blank())).toBe(true);
    expect(accepts(blank({ folders: [] }))).toBe(false);
  });

  it('leaves an optional list or a neutral value out instead of writing it empty or neutral', () => {
    expect(accepts(blank({ groups: [{ id: 'gp1', kind: 'people', palettes: [] }] }))).toBe(false);
    expect(accepts(blank({ lobby: { offers: [] } }))).toBe(true);
    expect(accepts(blank({ lobby: { offers: [], hidden: [] } }))).toBe(false);
    const person = { id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, profession: 'carrier' };
    expect(accepts(blank({ units: [{ ...person, behavior: ['needsFrozen'] }] }))).toBe(true);
    expect(accepts(blank({ units: [{ ...person, behavior: [] }] }))).toBe(false);
    const trained = (amount: number) => ({ ...person, experience: [{ track: 'smith_general', amount }] });
    expect(accepts(blank({ units: [trained(1)] }))).toBe(true);
    expect(accepts(blank({ units: [trained(0)] }))).toBe(false);
  });

  it('writes a flag only as true, an absent one meaning false', () => {
    const flagged = (fields: object) =>
      accepts(blank({ folders: [{ id: 'f1', rules: [{ ...rule, ...fields }] }] }));
    expect(flagged({ active: true, visible: true, repeat: true, skip: true })).toBe(true);
    for (const flag of ['active', 'visible', 'repeat', 'skip'])
      expect(flagged({ [flag]: false })).toBe(false);
    const { active: _active, visible: _visible, repeat: _repeat, ...bare } = rule;
    expect(accepts(blank({ folders: [{ id: 'f1', rules: [bare] }] }))).toBe(true);
    expect(accepts(blank({ lobby: { offers: [], fixedColors: false } }))).toBe(false);
    expect(accepts(blank({ victory: [{ kind: 'inhabitants', count: 5, soldiers: false }] }))).toBe(false);
  });

  it('names what a ban forbids in the field of its kind', () => {
    const banned = (ban: object) => accepts(blank({ start: { ...emptyStart, bans: [{ seat: 0, ...ban }] } }));
    expect(banned({ kind: 'profession', profession: 'druid' })).toBe(true);
    expect(banned({ kind: 'profession', profession: 'soldier', tribe: 'frank' })).toBe(true);
    expect(banned({ kind: 'houseType', houseType: 'tower' })).toBe(true);
    expect(banned({ kind: 'good', good: 'sword' })).toBe(true);
    expect(banned({ kind: 'good', profession: 'druid' })).toBe(false);
    expect(banned({ kind: 'profession', profession: 'soldier', weapon: 'sword' })).toBe(false);
    expect(banned({ kind: 'profession', profession: 'druid', allowed: true })).toBe(false);
  });

  it('dresses a seat in any color the game draws, and refuses a name it has not', () => {
    const seat = (color: string) => blank({ seats: [{ seat: 0, control: 'human', tribe: 'viking', color }] });
    expect(accepts(seat('lavender'))).toBe(true);
    expect(accepts(seat('mauve'))).toBe(false);
  });

  it('relates two different seats, and flags a pair with its lower seat first', () => {
    expect(accepts(blank({ relations: [{ from: 2, to: 2, stance: 'friend' }] }))).toBe(false);
    expect(accepts(blank({ relationFlags: [{ kind: 'hidden', a: 3, b: 0 }] }))).toBe(false);
    expect(accepts(blank({ relationFlags: [{ kind: 'hidden', a: 3, b: 3 }] }))).toBe(false);
  });

  it('owns animals by a seat or wild, every other unit by a seat', () => {
    const unit = (kind: string, fields: object) =>
      blank({ units: [{ id: 'u1', kind, hx: 4, hy: 4, seat: 'wild', ...fields }] });
    expect(accepts(unit('animal', { species: 'wolf' }))).toBe(true);
    expect(accepts(unit('building', { houseType: 'headquarters', set: 'viking' }))).toBe(false);
    expect(accepts(unit('person', { profession: 'carrier' }))).toBe(false);
    expect(accepts(unit('monster', { species: 'werewolf' }))).toBe(false);
    expect(accepts(unit('vehicle', { vehicleType: 'cart' }))).toBe(false);
    expect(accepts(unit('signpost', {}))).toBe(false);
  });

  it('names a person by his profession, or marks a man of no people without it', () => {
    const person = (fields: object) =>
      blank({ units: [{ id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, ...fields }] });
    expect(accepts(person({ noPeople: true }))).toBe(true);
    expect(accepts(person({ noPeople: true, tribe: 'viking' }))).toBe(false);
    expect(accepts(person({ noPeople: true, profession: 'carrier' }))).toBe(false);
    expect(accepts(person({ noPeople: true, equipment: { weapon: 'sword' } }))).toBe(false);
    expect(accepts(person({ tribe: 'viking' }))).toBe(false);
    expect(accepts(person({ profession: 'carrier' }))).toBe(true);
    expect(accepts(person({ tribe: 'frank', profession: 'carrier' }))).toBe(true);
  });

  it('gives a stage and a sex to a civilian alone, a weapon to a soldier and a name and a people to a hero', () => {
    const person = (fields: object) =>
      accepts(blank({ units: [{ id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, ...fields }] }));
    expect(person({ profession: 'civilian', stage: 'baby', sex: 'female' })).toBe(true);
    expect(person({ profession: 'civilian', stage: 'grown' })).toBe(false);
    expect(person({ profession: 'civilian', sex: 'male' })).toBe(false);
    expect(person({ profession: 'carrier', stage: 'child' })).toBe(false);
    expect(person({ profession: 'carrier', sex: 'female' })).toBe(false);
    expect(person({ profession: 'soldier', equipment: { weapon: 'sword' } })).toBe(true);
    expect(person({ profession: 'soldier' })).toBe(true);
    expect(person({ profession: 'carrier', equipment: { weapon: 'sword' } })).toBe(false);
    expect(person({ profession: 'soldier', equipment: {} })).toBe(false);
    expect(person({ tribe: 'viking', profession: 'hero', hero: 'bjarni' })).toBe(true);
    expect(person({ profession: 'hero', hero: 'bjarni' })).toBe(false);
    expect(person({ tribe: 'viking', profession: 'hero' })).toBe(false);
    expect(person({ profession: 'soldier', hero: 'bjarni' })).toBe(false);
  });

  it('gives a monster a species, a group and a body, and nothing a person has beside', () => {
    const monster = (fields: object) =>
      accepts(blank({ units: [{ id: 'u1', kind: 'monster', hx: 4, hy: 4, seat: 0, ...fields }] }));
    expect(monster({ species: 'werewolf', behavior: ['idle'], hitpoints: 500, scalePct: 120 })).toBe(true);
    expect(monster({ species: 'werewolf', tribe: 'viking' })).toBe(false);
    expect(monster({ species: 'werewolf', profession: 'soldier' })).toBe(false);
    expect(monster({ species: 'werewolf', equipment: { armor: 'mail' } })).toBe(false);
    expect(monster({ species: 'werewolf', experience: [{ track: 'fight', amount: 1 }] })).toBe(false);
  });

  it('holds its modules without versions, naming texts by text id', () => {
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
