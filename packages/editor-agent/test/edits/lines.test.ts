import { scopeOf } from '@open-northland/editor/model';
import {
  GOAL_FIELDS,
  type LineField,
  type MapContentNames,
  RESULT_FIELDS,
  type Route,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { type BatchName, createBatch } from '../../src/edits/batch.js';
import { checkLine, type LineList } from '../../src/edits/lines.js';
import { agentMapPort, agentModel, agentPorts, FILES, withFilms } from '../support/agent-map.js';

/** The closed chest graphic of the test's pack. */
const CHEST = 'chest wooden';

/** The names the catalogue's examples pick where a data pack has them. */
const NAMES: MapContentNames = {
  ...CONTENT_NAMES,
  tribes: ['viking', 'frank', 'wolves'],
  species: ['wolves'],
  jobs: ['carrier', 'soldier_sword_short', 'adult_animal'],
  goods: ['wood'],
  vehicles: ['ship_small'],
  buildings: ['barracks'],
  buildingSets: ['viking'],
  buildingLooks: [{ set: 'viking', houseType: 'barracks', stages: 2 }],
  landscape: [...CONTENT_NAMES.landscape, CHEST],
  chests: [CHEST],
};

/** The route the examples name. */
const ROUTE: Route = {
  id: 'rt1',
  kind: 'route',
  nodes: [
    { hx: 10, hy: 12 },
    { hx: 20, hy: 22 },
  ],
};

/** The fixture script with a group of every kind, a counter and a route under the ids the examples
 *  name. */
const script = (): ScriptDocument => ({
  ...rulesScript(),
  places: [...rulesScript().places, ROUTE],
  counters: [{ id: 'ct1', start: 0 }],
  buttons: [{ id: 'bt1', text: 't1', icon: 'star' }],
  questions: [{ id: 'q1', title: 't1', answers: [{ text: 't1' }, { text: 't1' }] }],
  groups: [
    { id: 'gp1', kind: 'people' },
    { id: 'gv1', kind: 'vehicles' },
    { id: 'gv2', kind: 'vehicles' },
    { id: 'gb1', kind: 'buildings' },
    { id: 'ga1', kind: 'animals' },
  ],
});

const SEAT_TRIBE_TEXT = "the seat's tribe";

/** The value a signature documents for optional field `field`: the text after `= ` up to the next field. */
function documented(signature: string, field: LineField, fields: readonly LineField[]): string | undefined {
  const marker = `${field.name}?: ${field.value} = `;
  const start = signature.indexOf(marker);
  if (start < 0) return undefined;
  const from = start + marker.length;
  const next = fields[fields.indexOf(field) + 1];
  const ends = next === undefined ? [] : [`, ${next.name}: `, `, ${next.name}?: `];
  const end = Math.min(
    ...ends.map((each) => signature.indexOf(each, from)).filter((at) => at >= 0),
    signature.length - 1,
  );
  return signature.slice(from, end);
}

/** A batch of no ops on `model`, the fixture map with `script`, its creates' names `batchNames`. */
function emptyBatch(
  written: ScriptDocument = script(),
  batchNames: ReadonlyMap<string, BatchName> = new Map(),
  model = agentModel(written),
) {
  const map = agentMapPort(model);
  const ports = { ...agentPorts(map), content: { ...agentPorts(map).content, names: NAMES } };
  const { texts, briefing } = scopeOf(model, null);
  const documents = { script: model.main.script, texts, briefing };
  return createBatch(
    { map: model, scope: null, documents, editor: model.editor, meta: model.meta, ports, placing: null },
    [],
    batchNames,
    new Set(),
    new Set(),
  );
}

const SPAWN = { kind: 'spawnPeople', figure: { profession: 'carrier' }, point: 'p1', count: 1 };

describe('a line an agent writes', () => {
  it('refuses a seat the map does not list, naming its seats, and never blames the tribe beside it', () => {
    const batch = emptyBatch();
    const check = (raw: object) => checkLine({ raw, path: ['actions', 0], list: 'actions' }, batch).problems;

    expect(check({ ...SPAWN, seat: 9 })).toEqual([
      {
        path: ['actions', 0, 'seat'],
        code: 'unknownSeat',
        message: 'got 9, a seat this map does not list. Its seats: 0 (viking), 1 (viking), 2 (frank).',
      },
    ]);
    const viking = { tribe: 'viking', profession: 'carrier' };
    expect(check({ ...SPAWN, seat: 9, figure: viking }).map((each) => each.code)).toEqual(['unknownSeat']);
    expect(check(SPAWN).map((each) => [each.path?.at(-1), each.code])).toEqual([['seat', 'missingField']]);
    expect(check({ ...SPAWN, seat: 2 })).toEqual([]);
    expect(check({ ...SPAWN, seat: 'wild' }).map((each) => [each.path?.at(-1), each.code])).toEqual([
      ['seat', 'invalidValue'],
    ]);
    const animal = { kind: 'spawnAnimal', species: 'wolves', point: 'p1' };
    expect(check({ ...animal, seat: 'wild' })).toEqual([]);
    expect(check({ ...animal, seat: 9 }).map((each) => each.message)).toEqual([
      'got 9, a seat this map does not list. Its seats: 0 (viking), 1 (viking), 2 (frank); or "wild".',
    ]);
  });

  it('resolves each rule a list names, a $name of the batch among them, and refuses one the scope lacks', () => {
    const created: BatchName = { name: '$storm', type: 'rule', target: 'rule', id: 'r6', op: 0 };
    const batch = emptyBatch(script(), new Map([[created.name, created]]));
    const draw = (rules: readonly string[]) =>
      checkLine(
        { raw: { kind: 'switchOnRandomRules', rules, count: 1 }, path: ['actions', 0], list: 'actions' },
        batch,
      );

    expect(draw(['$storm', 'r1']).line).toEqual({
      kind: 'switchOnRandomRules',
      rules: ['r6', 'r1'],
      count: 1,
    });
    expect(draw(['r1', 'r99']).problems.map((each) => [each.path, each.code])).toEqual([
      [['actions', 0, 'rules', 1], 'unknownId'],
    ]);
    expect(draw(['$calm']).problems.map((each) => [each.path, each.code])).toEqual([
      [['actions', 0, 'rules', 0], 'unknownName'],
    ]);
  });

  it('reports every problem of a line, checking the fields whose form passed', () => {
    const batch = emptyBatch();
    const problems = checkLine(
      { raw: { kind: 'sendGroup', group: 'gb1', destination: 5 }, path: ['actions', 0], list: 'actions' },
      batch,
    ).problems;
    expect(problems.map((each) => [each.path?.at(-1), each.code])).toEqual([
      ['destination', 'invalidValue'],
      ['group', 'wrongKind'],
    ]);
  });

  it('sends people or vehicles along a route of the scope or one the batch creates, and reads the ends of a march only there', () => {
    const created: BatchName = {
      name: '$road',
      type: 'route',
      target: 'place',
      kind: 'route',
      id: 'rt2',
      op: 0,
    };
    const gate: BatchName = { name: '$gate', type: 'point', target: 'place', kind: 'point', id: 'p2', op: 1 };
    const batch = emptyBatch(
      script(),
      new Map([
        [created.name, created],
        [gate.name, gate],
      ]),
    );
    const march = (destination: string, group = 'gp1') =>
      checkLine(
        {
          raw: { kind: 'sendGroup', group, destination, atEnd: 'backAndForth' },
          path: ['actions', 0],
          list: 'actions',
        },
        batch,
      );

    expect(march('rt1').problems).toEqual([]);
    expect(march('rt1', 'gv1').problems).toEqual([]);
    expect(march('$road').line).toEqual({
      kind: 'sendGroup',
      group: 'gp1',
      destination: 'rt2',
      atEnd: 'backAndForth',
    });
    expect(march('$gate').problems).toEqual([
      {
        path: ['actions', 0, 'atEnd'],
        code: 'invalidValue',
        message:
          'got "backAndForth", which this sendGroup line does not read. atEnd: read only where destination names a route, left out with a point: what each member does at the node his march ends on. Leave atEnd out or write "stay".',
      },
    ]);
    expect(march('a1').problems.map((each) => [each.path?.at(-1), each.code])).toEqual([
      ['destination', 'invalidValue'],
    ]);
    // A march turned to a point drops the end it held, which the agent did not write.
    const previous = { kind: 'sendGroup', group: 'gp1', destination: 'rt1', atEnd: 'loop' } as const;
    const written = { destination: 'p1' };
    const turned = checkLine(
      { raw: { ...previous, ...written }, path: ['set'], list: 'actions', previous, written },
      batch,
    );
    expect(turned.line).toEqual({ kind: 'sendGroup', group: 'gp1', destination: 'p1' });
  });

  it('holds a group, and the untagged form of a kind, to the kinds its field takes', () => {
    const batch = emptyBatch();
    const check = (raw: object) => checkLine({ raw, path: ['actions', 0], list: 'actions' }, batch).problems;
    expect(check({ kind: 'sendGroup', group: 'gv1', destination: 'p1' })).toEqual([]);
    expect(check({ kind: 'sendGroup', group: 'untaggedVehicles', destination: 'p1' })).toEqual([]);
    expect(check({ kind: 'sendGroup', group: 'untaggedBuildings', destination: 'p1' })).toEqual([
      {
        path: ['actions', 0, 'group'],
        code: 'wrongKind',
        message:
          'got "untaggedBuildings", the buildings in no group; group takes people or vehicles: a group of that kind or its untagged form.',
      },
    ]);
    expect(check({ kind: 'removeGroup', group: 'ga1' })).toEqual([]);
    expect(
      check({ kind: 'equipPeople', people: 'untaggedAnimals', good: 'wood' }).map((each) => each.code),
    ).toEqual(['wrongKind']);
  });

  it('lays a closed chest only by placeChest, and any other object only by placeObject', () => {
    const batch = emptyBatch();
    const check = (raw: object) => checkLine({ raw, path: ['actions', 0], list: 'actions' }, batch).problems;
    const chest = { kind: 'placeChest', point: 'p1', contents: 'empty', force: true };
    const object = { kind: 'placeObject', point: 'p1', size: 1, force: true };
    expect(check({ ...chest, object: CHEST })).toEqual([]);
    expect(check({ ...object, object: 'tree 01' })).toEqual([]);
    expect(check({ ...chest, object: 'tree 01' }).map((each) => each.code)).toEqual([
      'contentNames.notChest',
    ]);
    expect(check({ ...object, object: CHEST }).map(({ code, message }) => [code, message])).toEqual([
      [
        'chestNeedsContents',
        `got "${CHEST}", a closed chest: lay it with placeChest, which names what it holds.`,
      ],
    ]);
  });

  it('takes a film of the map and refuses any other file, naming the nearest films', () => {
    const batch = emptyBatch(script(), new Map(), withFilms(agentModel(script())));
    const play = (film: string) =>
      checkLine(
        { raw: { kind: 'playVideo', seat: 'every', film }, path: ['actions', 0], list: 'actions' },
        batch,
      ).problems;
    expect(play(FILES.film)).toEqual([]);
    expect(play(FILES.poster)).toEqual([
      {
        path: ['actions', 0, 'film'],
        code: 'unknownId',
        message: `got "${FILES.poster}". Nearest film files: ${FILES.unnamedFilm}, ${FILES.film} "Intro"; find_things kinds ["file"] lists them.`,
      },
    ]);
  });

  it('reports a misnamed field once, at the key that was meant for it', () => {
    const batch = emptyBatch();
    const problems = checkLine(
      { raw: { kind: 'timePassed', secs: 30 }, path: ['conditions', 0], list: 'conditions' },
      batch,
    ).problems;
    expect(problems).toEqual([
      {
        path: ['conditions', 0, 'secs'],
        code: 'unknownKey',
        message: 'got key "secs". Did you mean seconds? timePassed takes: seconds.',
      },
    ]);
  });

  it('offers the content names sharing a word part with a plain English guess', () => {
    const batch = emptyBatch();
    const ship = {
      kind: 'spawnVehicle',
      seat: 2,
      vehicleType: 'small ship',
      point: 'p1',
      withCaptain: false,
    };
    const problems = checkLine({ raw: ship, path: ['actions', 0], list: 'actions' }, batch).problems;
    expect(problems.map((each) => each.message)).toEqual(['got "small ship". Nearest: ship_small.']);
  });

  it('may leave out every optional field of a catalogue example and then holds the documented value', () => {
    const map = agentMapPort(withFilms(agentModel(script())));
    const ports = { ...agentPorts(map), content: { ...agentPorts(map).content, names: NAMES } };
    const { model } = map;
    const { texts, briefing } = scopeOf(model, null);
    const documents = { script: model.main.script, texts, briefing };
    const batch = createBatch(
      { map: model, scope: null, documents, editor: model.editor, meta: model.meta, ports, placing: null },
      [],
      new Map(),
      new Set(),
      new Set(),
    );
    const lineEntries = catalogueIndex(ports).entries.filter(
      ({ entry }) => entry.section === 'conditions' || entry.section === 'actions',
    );
    expect(lineEntries.length).toBe(Object.keys(GOAL_FIELDS).length + Object.keys(RESULT_FIELDS).length);

    const left = { fields: 0, seatTribes: 0 };
    for (const { entry } of lineEntries) {
      const list: LineList = entry.section === 'conditions' ? 'conditions' : 'actions';
      const table: Readonly<Record<string, readonly LineField[]>> =
        list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
      const fields = table[entry.name] ?? [];
      const example: Record<string, unknown> = JSON.parse(entry.example ?? '{}');
      const expected = new Map<string, unknown>();
      for (const field of fields) {
        const text = documented(entry.signature ?? '', field, fields);
        if (text === undefined) continue;
        delete example[field.name];
        const seat = documents.script.seats.find((each) => each.seat === example.seat);
        // A tribe the line may leave out is left out for the seat's own; a required one is filled.
        const seatTribe = field.optional === true ? undefined : seat?.tribe;
        expected.set(field.name, text === SEAT_TRIBE_TEXT ? seatTribe : JSON.parse(text));
        left.fields += 1;
        if (text === SEAT_TRIBE_TEXT) left.seatTribes += 1;
      }

      const checked = checkLine({ raw: example, path: [list, 0], list }, batch);

      expect(checked.problems, entry.name).toEqual([]);
      for (const [name, value] of expected) {
        expect(
          checked.line === null ? undefined : storedIn(checked.line, name),
          `${entry.name}.${name}`,
        ).toEqual(value);
      }
    }
    expect(left.fields).toBeGreaterThan(0);
    expect(left.seatTribes).toBeGreaterThan(0);
  });
});

describe('a condition an agent turns round', () => {
  it('keeps not: true, leaves the condition as its kind reads for false, and refuses anything else', () => {
    const batch = emptyBatch();
    const check = (raw: object) => checkLine({ raw, path: ['conditions', 0], list: 'conditions' }, batch);
    expect(check({ kind: 'ruleActive', rule: 'r1', not: true }).line).toEqual({
      kind: 'ruleActive',
      not: true,
      rule: 'r1',
    });
    expect(check({ kind: 'ruleActive', rule: 'r1', not: false }).line).toEqual({
      kind: 'ruleActive',
      rule: 'r1',
    });
    expect(check({ kind: 'ruleActive', rule: 'r1', not: 'yes' }).problems.map((each) => each.path)).toEqual([
      ['conditions', 0, 'not'],
    ]);
  });
});
