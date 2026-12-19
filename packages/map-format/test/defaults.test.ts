import { describe, expect, it } from 'vitest';
import {
  BRIEFING_DEFAULTS,
  type FormatDefault,
  META_DEFAULTS,
  SCRIPT_DEFAULTS,
  TERRAIN_DEFAULTS,
  TEXTS_DEFAULTS,
} from '../src/defaults.js';
import type { LoweringRows } from '../src/lower/names.js';
import { lowerScript } from '../src/lower/script.js';
import { MetaShape } from '../src/meta.js';
import { ScriptDocument, ScriptShape } from '../src/script/document.js';
import { TerrainShape } from '../src/terrain/document.js';
import { BriefingShape } from '../src/texts/briefing.js';
import { TextsShape } from '../src/texts/document.js';
import { buildingRows } from './support/building-rows.js';
import { optionalFields } from './support/optional-fields.js';
import { NAMES, PERSON, rule, script } from './validate/fixture.js';

/** What becomes of a default field: written out where absent, or left out where it holds the
 *  default. */
type Edit = 'fill' | 'strip';

/**
 * `node` with the field at `path` edited as `edit` says against the default `value`, wherever its
 * parent stands: a list's every entry, a union's member of the kind `[key=a|b]` names. Each change is
 * counted in `changed`.
 */
function withField(
  node: unknown,
  path: readonly string[],
  edit: Edit,
  value: unknown,
  changed: { count: number },
): unknown {
  if (Array.isArray(node)) return node.map((entry) => withField(entry, path, edit, value, changed));
  if (typeof node !== 'object' || node === null) return node;
  const [segment, ...rest] = path;
  if (segment === undefined) return node;
  const match = /^([^[]*)\[(\w+)=([^\]]+)\]$/.exec(segment);
  const key = match?.[1] ?? segment;
  const record = node as Readonly<Record<string, unknown>>;
  const holder = key === '' ? node : record[key];
  if (match !== null) {
    const [, , tag, kinds = ''] = match;
    const member = (entry: unknown) =>
      kinds.split('|').includes(String((entry as Readonly<Record<string, unknown>>)[tag ?? ''] ?? ''));
    const entries = Array.isArray(holder) ? holder : [holder];
    const next = entries.map((entry) =>
      member(entry) ? withField(entry, rest, edit, value, changed) : entry,
    );
    const placed = Array.isArray(holder) ? next : next[0];
    return key === '' ? placed : { ...record, [key]: placed };
  }
  if (rest.length > 0)
    return key in record ? { ...record, [key]: withField(record[key], rest, edit, value, changed) } : node;
  if (edit === 'fill') {
    if (key in record) return node;
    changed.count++;
    return { ...record, [key]: value };
  }
  if (JSON.stringify(record[key]) !== JSON.stringify(value)) return node;
  changed.count++;
  const { [key]: _, ...without } = record;
  return without;
}

/** A path of `defaults.ts` as its segments: a union member stays on the key before it. */
const segments = (path: string): string[] => path.split(/\.(?![^[]*\])/);

const fieldsOf = (schema: unknown) => new Map(optionalFields(schema).map((field) => [field.path, field]));

describe('format defaults', () => {
  it.each([
    ['terrain', TerrainShape, TERRAIN_DEFAULTS],
    ['script', ScriptShape, SCRIPT_DEFAULTS],
    ['meta', MetaShape, META_DEFAULTS],
    ['texts', TextsShape, TEXTS_DEFAULTS],
    ['briefing', BriefingShape, BRIEFING_DEFAULTS],
  ] as const)('name what every optional field of the %s document stands for', (_, schema, defaults) => {
    const fields = fieldsOf(schema);
    expect([...fields.keys()].sort()).toEqual(Object.keys(defaults).sort());
    for (const [path, field] of fields) {
      const named: FormatDefault | undefined = defaults[path];
      // A field parsing fills holds the value its default names.
      if (field.filled !== undefined) expect([path, named]).toEqual([path, field.filled]);
    }
  });

  it('lowers a script with its defaults left out as it lowers it with them written out', () => {
    const rows: LoweringRows = {
      ...buildingRows(NAMES),
      tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
      jobs: [{ typeId: 3, id: 'carrier' }],
      goods: [{ typeId: 4, id: 'axe' }],
    };
    // One seat without limits and one with a cap alone, so both defaults of `civilians` are written,
    // a patrol without a pause and a build without a count.
    const patrol = {
      kind: 'patrol',
      weight: 1,
      condition: 'always',
      soldiers: { min: 1 },
      route: 'rt1',
      orders: 'attack',
    };
    const build = { kind: 'build', condition: 'always', houseType: 'home', area: 'a1' };
    const computer = [
      { seat: 1, conditions: [], tasks: [patrol, build] },
      { seat: 2, civilians: { cap: 50 }, conditions: [], tasks: [] },
    ];
    // A casualty count, a health condition, a random time, a carried good, a house damage, an equip line
    // and a march, so the defaulted fields of their kinds are written.
    const casualties = {
      id: 'r1',
      require: 'all',
      conditions: [
        { kind: 'casualtyCount', seat: 0, count: 1, tally: 'peopleLost' },
        { kind: 'groupHealthAtMost', group: 'untaggedPeople', healthPct: 50 },
        { kind: 'randomTimePassed', seconds: 60 },
        { kind: 'peopleCarryEquipment', group: 'untaggedPeople', good: 'axe' },
      ],
      actions: [
        { kind: 'damageBuildingsInArea', seat: 0, area: 'a1', amount: 100, except: 'none' },
        { kind: 'equipPeople', people: 'untaggedPeople', good: 'axe' },
        { kind: 'setPeopleBehaviorInArea', seat: 0, area: 'a1', behavior: ['walksSlowly'], active: true },
        { kind: 'sendGroup', group: 'untaggedPeople', destination: 'rt1' },
      ],
    };
    // A building and a line that puts one up, each at the first stage of its look.
    const home = { houseType: 'home', set: 'frank' };
    const units = [PERSON, { id: 'u2', kind: 'building', hx: 2, hy: 2, seat: 0, ...home }];
    const spawn = { kind: 'spawnBuilding', seat: 0, ...home, built: true, point: 'p1', into: 'none' };
    // A music line, so how it plays is written, and a sound and a page line, so who meets each is.
    const music = { kind: 'playMusic', seat: 0, music: 'mapMusic' };
    const sound = { kind: 'playSound', sound: 'hammerWood', point: 'p1' };
    const page = { kind: 'showPage', page: 'pg1', current: false };
    // A counter line, so what it does with its amount is written.
    const counted = { kind: 'addToCounter', counter: 'ct1', amount: 2 };
    // A line of each counting info kind, so whose units it counts is written.
    const shown = { seat: 0, infoLine: 1, text: 't1', area: 'a1', secondNumber: 0 };
    const counts = [
      { kind: 'showInfoGoodsAmountInArea', ...shown, good: 'axe' },
      { kind: 'showInfoBuildingCountInArea', ...shown, houseType: 'home' },
      { kind: 'showInfoPersonCountInArea', ...shown },
      { kind: 'showInfoSoldierCountInArea', ...shown },
      { kind: 'showInfoAnimalCountInArea', ...shown, species: 'elk' },
    ];
    const folders = [
      { id: 'f1', rules: [casualties, rule('r2', [], [spawn, music, sound, page, counted, ...counts])] },
    ];
    const places = [
      { id: 'a1', kind: 'area', hx: 2, hy: 2, range: 3 },
      { id: 'p1', kind: 'point', hx: 4, hy: 4 },
      {
        id: 'rt1',
        kind: 'route',
        nodes: [
          { hx: 4, hy: 4 },
          { hx: 2, hy: 2 },
        ],
      },
    ];
    const counters = [{ id: 'ct1', start: 0 }];
    const base = script({ computer, units, places, folders, counters });
    let absent: unknown = base;
    let written: unknown = base;
    for (const [path, named] of Object.entries(SCRIPT_DEFAULTS)) {
      if (typeof named !== 'object') continue;
      absent = withField(absent, segments(path), 'strip', named.value, { count: 0 });
      const changed = { count: 0 };
      written = withField(written, segments(path), 'fill', named.value, changed);
      // Every default the table names is written somewhere, so none goes untested.
      expect([path, changed.count > 0]).toEqual([path, true]);
    }
    const lowered = (document: unknown) => lowerScript(ScriptDocument.parse(document), rows).script;
    expect(lowered(absent)).toEqual(lowered(written));
  });
});
