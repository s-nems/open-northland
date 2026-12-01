import { type Rule, ScriptDocument, writeMapDocument } from '@open-northland/data/map-format';
import { openMapModel } from '../../src/model/index.js';
import { MAP_ID, openedFixture } from './map.js';

const header = { document: 'script', format: 1, map: MAP_ID } as const;

/** The parts of a script the rule tests do not read. */
const REST = {
  seats: [
    { seat: 0, type: 'human', tribe: 'viking', colour: 'blue' },
    { seat: 1, type: 'computer', tribe: 'viking', colour: 'red' },
    { seat: 2, type: 'computer', tribe: 'frank', colour: 'yellow' },
  ],
  relations: [],
  relationLocks: [],
  families: [],
  start: { papers: [], permissions: [], weather: [] },
  modules: {},
  unparsed: [],
} as const;

/**
 * A small campaign script whose rules name every kind of thing a line can name. Folder `f1` „Start”:
 * `r1` opens the map and switches `r2` on; `r2` waits for group `g1` in area `a1`, then asks for the
 * tribute `tr1`, raises the signal `sg1` and switches `r3` on; `r3` repeats with a pause, sends `g1`
 * to point `p1` and switches `r2` off. Folder `f2` „Koniec”: `r4` waits for `r3` and wins, listed in
 * the objectives with the text `t1`; `r5` switches itself on mid-way and sets the weather in square
 * `sq1`. Seat 1's computer program defends area `a2` and spawns into group `g1` at point `p1`.
 */
export function rulesScript(): ScriptDocument {
  return ScriptDocument.parse({
    header,
    ...REST,
    places: [
      { id: 'p1', kind: 'point', hx: 10, hy: 12, label: 'Plaża' },
      { id: 'a1', kind: 'area', hx: 20, hy: 22, range: 5, label: 'Wioska' },
      { id: 'a2', kind: 'area', hx: 30, hy: 32, range: 8 },
      { id: 'sq1', kind: 'square', hx: 40, hy: 42, half: 6 },
    ],
    groups: [
      { id: 'g1', kind: 'people', number: 200, label: 'Bjarni' },
      { id: 'g2', kind: 'buildings', number: 300 },
    ],
    signals: [{ id: 'sg1', slot: 3, label: 'Atak' }],
    tributes: [{ id: 'tr1', slot: 0 }],
    units: [
      { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier', group: 'g1' },
      { id: 'u2', kind: 'building', hx: 4, hy: 4, seat: 1, house: 'viking hq', level: 0, group: 'g2' },
      { id: 'u3', kind: 'person', hx: 6, hy: 6, seat: 1, tribe: 'viking', job: 'carrier' },
    ],
    folders: [
      {
        id: 'f1',
        label: 'Start',
        rules: [
          {
            id: 'r1',
            label: 'Odprawa',
            active: true,
            visible: false,
            require: 'all',
            conditions: [{ kind: 'always' }],
            actions: [
              { kind: 'showPage', page: 'pg1', current: false },
              { kind: 'revealArea', seat: 0, area: 'wholeMap' },
              { kind: 'switchOnRule', rule: 'r2' },
            ],
          },
          {
            id: 'r2',
            active: false,
            visible: false,
            require: 'all',
            conditions: [{ kind: 'peopleInArea', people: 'g1', area: 'a1' }],
            actions: [
              { kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' },
              { kind: 'setSignal', seat: 1, signal: 'sg1', raised: true },
              { kind: 'switchOnRule', rule: 'r3' },
            ],
          },
          {
            id: 'r3',
            active: false,
            visible: false,
            require: 'all',
            conditions: [
              { kind: 'seatDefeated', seat: 2 },
              { kind: 'timePassed', seconds: 60 },
            ],
            actions: [
              { kind: 'sendPeople', people: 'g1', point: 'p1' },
              { kind: 'switchOffRule', rule: 'r2' },
            ],
            repeat: true,
          },
        ],
      },
      {
        id: 'f2',
        label: 'Koniec',
        rules: [
          {
            id: 'r4',
            active: true,
            visible: true,
            goalText: 't1',
            require: 'all',
            conditions: [{ kind: 'ruleLastHeld', rule: 'r3' }],
            actions: [{ kind: 'winMatch', seat: 0 }],
          },
          {
            id: 'r5',
            active: true,
            visible: false,
            require: 'any',
            conditions: [{ kind: 'timePassed', seconds: 600 }, { kind: 'always' }],
            actions: [
              { kind: 'setWeather', square: 'sq1', weather: 'snow', density: 5000 },
              { kind: 'switchOnRule', rule: 'r5' },
              { kind: 'sendPeople', people: 'untagged', point: null },
            ],
          },
        ],
      },
    ],
    computer: [
      {
        seat: 1,
        allDisabled: false,
        computerDisabled: false,
        disabledModules: [],
        defaultPosition: 'a2',
        conditions: [{ kind: 'onExternal', signal: 'sg1', raised: false }],
        tasks: [
          { kind: 'defend', weight: 1, condition: 3, area: 'a2', min: 2, max: 10 },
          {
            kind: 'createCreatures',
            weight: 1,
            condition: 'always',
            tribe: 'viking',
            job: 'carrier',
            point: 'p1',
            group: 'g1',
            count: 4,
            once: true,
          },
        ],
        unparsed: [],
      },
    ],
  });
}

/** The size of the largest content script: rules, conditions, actions, units and places. */
export const LARGEST_SCRIPT = { rules: 526, conditions: 526, actions: 5844, units: 2422, places: 497 };
/** Groups, tributes and signals of the large script; the content's largest script names fewer. */
const LARGE_GROUPS = 400;
const LARGE_TRIBUTES = 40;
const LARGE_SIGNALS = 20;
const FIRST_GROUP_NUMBER = 200;
const SEATS = 3;
const SECONDS = 600;
/** Units stand in rows of this many nodes. */
const UNITS_PER_ROW = 100;

/**
 * A script of {@link LARGEST_SCRIPT}'s size, in one folder as an imported map has it. Every rule waits
 * for one thing and runs eleven or twelve actions that switch the next rules on and off, spawn, send,
 * tax and pay, so each rule, place, group and tribute is named many times over.
 */
export function largeScript(): ScriptDocument {
  const { rules, actions, units, places } = LARGEST_SCRIPT;
  const points = Math.ceil(places / 2);
  const areas = places - points;
  const place = (n: number) => `p${n % points}` as const;
  const area = (n: number) => `a${n % areas}` as const;
  const group = (n: number) => `g${n % LARGE_GROUPS}` as const;
  const tribute = (n: number) => `tr${n % LARGE_TRIBUTES}` as const;
  const rule = (n: number) => `r${n % rules}` as const;
  const condition = (n: number): Rule['conditions'][number] => {
    switch (n % 4) {
      case 0:
        return { kind: 'timePassed', seconds: SECONDS };
      case 1:
        return { kind: 'ruleLastHeld', rule: rule(n - 1) };
      case 2:
        return { kind: 'peopleInArea', people: group(n), area: area(n) };
      default:
        return { kind: 'tributePaid', tribute: tribute(n) };
    }
  };
  const action = (n: number, at: number): Rule['actions'][number] => {
    const k = n + at;
    switch (at % 8) {
      case 0:
        return { kind: 'switchOnRule', rule: rule(n + 1) };
      case 1:
        return { kind: 'switchOffRule', rule: rule(n + 2) };
      case 2:
        return {
          kind: 'spawnPeople',
          seat: k % SEATS,
          tribe: 'viking',
          job: 'carrier',
          point: place(k),
          people: group(k),
          behaviour: 0,
          count: 4,
        };
      case 3:
        return { kind: 'sendPeople', people: group(k), point: place(k + 1) };
      case 4:
        return { kind: 'openTribute', tribute: tribute(k), from: 0, to: 1, text: 't1' };
      case 5:
        return { kind: 'addTributeGoods', tribute: tribute(k), good: 'wood', amount: 20 };
      case 6:
        return { kind: 'teleportSeatFromArea', seat: k % SEATS, area: area(k), destination: place(k + 2) };
      default:
        return { kind: 'withdrawTribute', tribute: tribute(k) };
    }
  };
  const actionsPer = Math.floor(actions / rules);
  const longer = actions - actionsPer * rules;
  const ruleList: Rule[] = Array.from({ length: rules }, (_, n) => ({
    id: rule(n),
    active: n === 0,
    visible: false,
    require: 'all',
    conditions: [condition(n)],
    actions: Array.from({ length: actionsPer + (n < longer ? 1 : 0) }, (_, at) => action(n, at)),
  }));
  return ScriptDocument.parse({
    header,
    ...REST,
    places: [
      ...Array.from({ length: points }, (_, n) => ({ id: place(n), kind: 'point', hx: n, hy: n })),
      ...Array.from({ length: areas }, (_, n) => ({ id: area(n), kind: 'area', hx: n, hy: n, range: 5 })),
    ],
    groups: Array.from({ length: LARGE_GROUPS }, (_, n) => ({
      id: group(n),
      kind: 'people',
      number: FIRST_GROUP_NUMBER + n,
    })),
    signals: Array.from({ length: LARGE_SIGNALS }, (_, n) => ({ id: `sg${n}`, slot: n })),
    tributes: Array.from({ length: LARGE_TRIBUTES }, (_, n) => ({ id: tribute(n), slot: n })),
    units: Array.from({ length: units }, (_, n) => ({
      id: `u${n}`,
      kind: 'person',
      hx: n % UNITS_PER_ROW,
      hy: Math.floor(n / UNITS_PER_ROW),
      seat: n % SEATS,
      tribe: 'viking',
      job: 'carrier',
      group: group(n),
    })),
    folders: [{ id: 'f1', rules: ruleList }],
    computer: [],
  });
}

/** The fixture map with `script` as its main script, open in a model, and the store holding it. */
export function openWithScript(script: ScriptDocument) {
  const { map, stored } = openedFixture();
  const model = openMapModel({ ...map, main: { ...map.main, script } });
  const documents = { ...stored.documents, script: writeMapDocument(ScriptDocument, script) };
  return { model, stored: { ...stored, documents } };
}
