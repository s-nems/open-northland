import { MAP_FORMAT_VERSION, type Rule, ScriptDocument, writeMapDocument } from '@open-northland/map-format';
import { openMapModel } from '../../src/model/index.js';
import type { EndingNames } from '../../src/rules/script/ending.js';
import { MAP_ID, openedFixture } from './map.js';

const header = { document: 'script', format: MAP_FORMAT_VERSION, map: MAP_ID } as const;

/** The parts of a script the rule tests do not read. */
const REST = {
  seats: [
    { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
    { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
    { seat: 2, control: 'computer', tribe: 'frank', color: 'yellow' },
  ],
  victory: [],
  relations: [],
  relationFlags: [],
  families: [],
  start: { papers: [], bans: [], weather: [] },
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
      { id: 'sq1', kind: 'square', hx: 40, hy: 42, range: 6 },
    ],
    groups: [
      { id: 'gp200', kind: 'people', label: 'Bjarni' },
      { id: 'gb300', kind: 'buildings' },
    ],
    signals: [{ id: 'sg1', label: 'Atak' }],
    tributes: [{ id: 'tr1' }],
    units: [
      { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier', group: 'gp200' },
      {
        id: 'u2',
        kind: 'building',
        hx: 4,
        hy: 4,
        seat: 1,
        houseType: 'viking hq',
        set: 'viking',
        group: 'gb300',
      },
      { id: 'u3', kind: 'person', hx: 6, hy: 6, seat: 1, profession: 'carrier' },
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
            require: 'all',
            conditions: [{ kind: 'groupInArea', group: 'gp200', area: 'a1' }],
            actions: [
              { kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' },
              { kind: 'setSignal', seat: 1, signal: 'sg1', raised: true },
              { kind: 'switchOnRule', rule: 'r3' },
            ],
          },
          {
            id: 'r3',
            require: 'all',
            conditions: [
              { kind: 'seatDefeated', seat: 2 },
              { kind: 'timePassed', seconds: 60 },
            ],
            actions: [
              { kind: 'sendGroup', group: 'gp200', destination: 'p1' },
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
            objective: 't1',
            require: 'all',
            conditions: [{ kind: 'ruleLastHeld', rule: 'r3' }],
            actions: [{ kind: 'winMatch', seat: 0 }],
          },
          {
            id: 'r5',
            active: true,
            require: 'any',
            conditions: [{ kind: 'timePassed', seconds: 600 }, { kind: 'always' }],
            actions: [
              { kind: 'setWeather', square: 'sq1', weather: 'snow', density: 5000 },
              { kind: 'switchOnRule', rule: 'r5' },
              { kind: 'sendGroup', group: 'untaggedPeople', destination: null },
            ],
          },
        ],
      },
    ],
    computer: [
      {
        seat: 1,
        idleArea: 'a2',
        conditions: [{ kind: 'signalRaised', signal: 'sg1' }],
        tasks: [
          { kind: 'defend', weight: 1, condition: 'sg1', area: 'a2', soldiers: { min: 2, max: 10 } },
          {
            kind: 'spawnPeople',
            condition: 'always',
            figure: { profession: 'carrier' },
            point: 'p1',
            into: 'gp200',
            count: 4,
            once: true,
          },
        ],
      },
    ],
  });
}

/** {@link rulesScript} with r4 asking goods of `tr1`, withdrawing it and the signal, r5 waiting for the payment
 *  and sending the signal to seat 2, r3 left out of the game and sending it to seat 0, and a second
 *  computer seat whose plan waits for the signal raised at the start. */
export function thingsScript(): ScriptDocument {
  const base = rulesScript();
  const lines: Readonly<Record<string, { conditions?: readonly object[]; actions?: readonly object[] }>> = {
    r3: { actions: [{ kind: 'setSignal', seat: 0, signal: 'sg1', raised: true }] },
    r4: {
      actions: [
        { kind: 'addTributeGoods', tribute: 'tr1', good: 'wood', amount: 20 },
        { kind: 'withdrawTribute', tribute: 'tr1' },
        { kind: 'setSignal', seat: 1, signal: 'sg1', raised: false },
      ],
    },
    r5: {
      conditions: [{ kind: 'tributePaid', tribute: 'tr1' }],
      actions: [{ kind: 'setSignal', seat: 2, signal: 'sg1', raised: null }],
    },
  };
  const computer = base.computer[0];
  return ScriptDocument.parse({
    ...base,
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        const extra = lines[rule.id];
        if (extra === undefined) return rule;
        return {
          ...rule,
          ...(rule.id === 'r3' ? { skip: true } : {}),
          conditions: [...rule.conditions, ...(extra.conditions ?? [])],
          actions: [...rule.actions, ...(extra.actions ?? [])],
        };
      }),
    })),
    computer: [
      ...base.computer,
      {
        ...computer,
        seat: 2,
        conditions: [
          { kind: 'signalRaised', signal: 'sg1', label: 'Brama', raisedAtStart: true },
          { kind: 'signalRaised', signal: 'sg4' },
        ],
        tasks: [],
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
  const group = (n: number) => `gp${FIRST_GROUP_NUMBER + (n % LARGE_GROUPS)}` as const;
  const tribute = (n: number) => `tr${n % LARGE_TRIBUTES}` as const;
  const rule = (n: number) => `r${n % rules}` as const;
  const condition = (n: number): Rule['conditions'][number] => {
    switch (n % 4) {
      case 0:
        return { kind: 'timePassed', seconds: SECONDS };
      case 1:
        return { kind: 'ruleLastHeld', rule: rule(n - 1) };
      case 2:
        return { kind: 'groupInArea', group: group(n), area: area(n) };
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
          figure: { profession: 'carrier' },
          point: place(k),
          into: group(k),
          behavior: [],
          count: 4,
        };
      case 3:
        return { kind: 'sendGroup', group: group(k), destination: place(k + 1) };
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
    ...(n === 0 ? { active: true as const } : {}),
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
    groups: Array.from({ length: LARGE_GROUPS }, (_, n) => ({ id: group(n), kind: 'people' })),
    signals: Array.from({ length: LARGE_SIGNALS }, (_, n) => ({ id: `sg${n}` })),
    tributes: Array.from({ length: LARGE_TRIBUTES }, (_, n) => ({ id: tribute(n) })),
    units: Array.from({ length: units }, (_, n) => ({
      id: `u${n}`,
      kind: 'person',
      hx: n % UNITS_PER_ROW,
      hy: Math.floor(n / UNITS_PER_ROW),
      seat: n % SEATS,
      profession: 'carrier',
      group: group(n),
    })),
    folders: [{ id: 'f1', rules: ruleList }],
    computer: [],
  });
}

/** The fixture map with `script` as its main script, open in a model, and the store holding it. */
export function openWithScript(script: ScriptDocument, subScript?: ScriptDocument) {
  const { map, stored } = openedFixture();
  const subMaps = new Map(
    [...map.subMaps].map(([id, scope]) => [id, { ...scope, script: subScript ?? scope.script }]),
  );
  const model = openMapModel({ ...map, main: { ...map.main, script }, subMaps });
  const documents = { ...stored.documents, script: writeMapDocument(ScriptDocument, script) };
  return { model, stored: { ...stored, documents } };
}

/** The names an ending writes: its folder's `folder`, and a seat's number in a new group's name. */
export function endingNames(folder: string): EndingNames {
  return { folder, group: (seat) => `Główny budynek ${seat}` };
}
