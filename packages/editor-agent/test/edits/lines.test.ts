import { scopeOf } from '@open-northland/editor/model';
import {
  GOAL_FIELDS,
  type LineField,
  type MapContentNames,
  RESULT_FIELDS,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { createBatch } from '../../src/edits/batch.js';
import { checkLine, type LineList } from '../../src/edits/lines.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

/** The names the catalogue's examples pick where a data pack has them. */
const NAMES: MapContentNames = {
  ...CONTENT_NAMES,
  tribes: ['viking', 'frank', 'wolves'],
  species: ['wolves'],
  jobs: ['carrier', 'soldier_sword_short', 'adult_animal'],
  goods: ['wood'],
  vehicles: ['ship_small'],
  buildings: ['barracks'],
  houses: [{ name: 'viking barracks', levels: [0, 1] }],
};

/** The fixture script with a group of every kind under the ids the examples name. */
const script = (): ScriptDocument => ({
  ...rulesScript(),
  groups: [
    { id: 'g1', kind: 'people', number: 200 },
    { id: 'g2', kind: 'vehicles', number: 201 },
    { id: 'g3', kind: 'buildings', number: 202 },
    { id: 'g4', kind: 'animals', number: 203 },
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

/** A batch of no ops on the fixture map with `script`. */
function emptyBatch(written: ScriptDocument = script()) {
  const map = agentMapPort(agentModel(written));
  const ports = { ...agentPorts(map), content: { ...agentPorts(map).content, names: NAMES } };
  const { model } = map;
  const { texts, briefing } = scopeOf(model, null);
  const documents = { script: model.main.script, texts, briefing };
  return createBatch(
    { map: model, scope: null, documents, editor: model.editor, meta: model.meta, ports, placing: null },
    [],
    new Map(),
    new Set(),
    new Set(),
  );
}

const SPAWN = { kind: 'spawnPeople', job: 'carrier', point: 'p1', count: 1 };

describe('a line an agent writes', () => {
  it('refuses a seat the map does not list, naming its seats, and never blames the tribe beside it', () => {
    const batch = emptyBatch();
    const check = (raw: object) => checkLine({ raw, path: ['actions', 0], list: 'actions' }, batch).problems;

    expect(check({ ...SPAWN, seat: 9 })).toEqual([
      {
        path: ['actions', 0, 'seat'],
        code: 'unknownSeat',
        message:
          'got 9, a seat this map does not list. Its seats: 0 (viking), 1 (viking), 2 (frank); or "wild".',
      },
    ]);
    expect(check({ ...SPAWN, seat: 9, tribe: 'viking' }).map((each) => each.code)).toEqual(['unknownSeat']);
    expect(check(SPAWN).map((each) => [each.path?.at(-1), each.code])).toEqual([['seat', 'missingField']]);
    expect(check({ ...SPAWN, seat: 2 })).toEqual([]);
    expect(check({ ...SPAWN, seat: 'wild', tribe: 'wolves' })).toEqual([]);
    expect(check({ ...SPAWN, seat: 'wild' }).map((each) => [each.path?.at(-1), each.code])).toEqual([
      ['tribe', 'missingField'],
    ]);
  });

  it('reports every problem of a line, checking the fields whose form passed', () => {
    const batch = emptyBatch();
    const problems = checkLine(
      { raw: { kind: 'sendPeople', people: 'g3', point: 5 }, path: ['actions', 0], list: 'actions' },
      batch,
    ).problems;
    expect(problems.map((each) => [each.path?.at(-1), each.code])).toEqual([
      ['point', 'invalidValue'],
      ['people', 'wrongKind'],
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
    const problems = checkLine(
      { raw: { ...SPAWN, seat: 2, job: 'swordsman' }, path: ['actions', 0], list: 'actions' },
      batch,
    ).problems;
    expect(problems.map((each) => each.message)).toEqual([
      'got "swordsman". Nearest: soldier_sword_short, carrier, adult_animal.',
    ]);
  });

  it('may leave out every optional field of a catalogue example and then holds the documented value', () => {
    const map = agentMapPort(agentModel(script()));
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
        expected.set(field.name, text === SEAT_TRIBE_TEXT ? seat?.tribe : JSON.parse(text));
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
