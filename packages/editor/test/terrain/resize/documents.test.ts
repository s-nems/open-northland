import { HALF_CELLS_PER_CELL, START_POSITIONS_SECTION } from '@open-northland/data';
import { MetaDocument, ScriptDocument, WEATHER_SECTION } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { nodeShift, type ResizeFrame, resizeFrame } from '../../../src/model/index.js';
import { movedMarks, movedScript } from '../../../src/terrain/resize/documents.js';
import { openedFixture } from '../../fixtures/map.js';
import { siegeScript } from '../../fixtures/siege.js';

/** The map the script stands on: 160 x 140 nodes. */
const SIZE = { width: 80, height: 70 } as const;

/**
 * The siege script with a node in every place the format's script holds one, on a map of `SIZE`: its
 * four places, units of every kind with family, home, workplace and crew links, two weather areas
 * between two weather lines kept as written, a siege whose targets have sea landings and whose porters
 * have a flag, two heroes, two kept start positions and a rule line kept as written.
 */
function everyNode(): ScriptDocument {
  const base = siegeScript();
  const siege = base.modules.siege;
  if (siege === undefined) throw new Error('the siege fixture holds a siege');
  const person = { kind: 'person', seat: 0, tribe: 'viking', job: 'carrier' } as const;
  return ScriptDocument.parse({
    ...base,
    units: [
      {
        id: 'u1',
        ...person,
        hx: 2,
        hy: 2,
        group: 'g1',
        attachedTo: ['u2', 'u6'],
        crews: { vehicle: 'u5', inside: false },
      },
      { id: 'u2', kind: 'building', hx: 4, hy: 4, seat: 1, house: 'viking hq', level: 0, group: 'g2' },
      { id: 'u3', ...person, hx: 150, hy: 6 },
      { id: 'u4', kind: 'animal', hx: 10, hy: 130, seat: 'wild', species: 'sheep' },
      { id: 'u5', kind: 'vehicle', hx: 140, hy: 130, seat: 0, tribe: 'viking', vehicle: 'handcart' },
      { id: 'u6', kind: 'building', hx: 100, hy: 125, seat: 0, house: 'viking home', level: 0 },
      { id: 'u7', kind: 'signpost', hx: 50, hy: 60, seat: 0 },
    ],
    families: [
      { kind: 'marry', woman: 'u3', man: 'u1' },
      { kind: 'childOf', child: 'u1', woman: 'u3' },
    ],
    places: [
      { id: 'p1', kind: 'point', hx: 10, hy: 12, label: 'Plaża' },
      { id: 'a1', kind: 'area', hx: 130, hy: 22, range: 5, label: 'Wioska' },
      { id: 'a2', kind: 'area', hx: 30, hy: 32, range: 8 },
      { id: 'sq1', kind: 'square', hx: 40, hy: 135, half: 6 },
    ],
    start: {
      ...base.start,
      weather: [
        { weather: 'rain', min: { hx: 10, hy: 10 }, max: { hx: 20, hy: 20 }, density: 5000 },
        { weather: 'snow', min: { hx: 100, hy: 100 }, max: { hx: 130, hy: 110 }, density: 10_000 },
        { weather: 'sand', min: { hx: 125, hy: 125 }, max: { hx: 158, hy: 138 }, density: 2500 },
      ],
    },
    modules: {
      ...base.modules,
      siege: {
        ...siege,
        stronghold: { ...siege.stronghold, x: 60, y: 60 },
        attacks: {
          ...siege.attacks,
          targets: [
            {
              seat: 0,
              raider: 3,
              x: 20,
              y: 20,
              landings: [
                { spawnX: 2, spawnY: 4, x: 10, y: 20 },
                { spawnX: 155, spawnY: 4, x: 30, y: 20 },
              ],
            },
            { seat: 1, raider: 4, x: 150, y: 30, landings: [] },
          ],
        },
        porters: { count: 3, vehicle: 'handcart', x: 125, y: 40, radius: 40 },
      },
      heroes: {
        placed: [
          {
            seat: 1,
            job: 'soldier',
            tribe: 'viking',
            x: 44,
            y: 46,
            hitpoints: 100,
            equipment: [],
            hero: true,
          },
          {
            seat: 2,
            job: 'soldier',
            tribe: 'frank',
            x: 140,
            y: 46,
            hitpoints: 100,
            equipment: [],
            hero: true,
          },
        ],
      },
    },
    folders: [
      ...base.folders,
      {
        id: 'f9',
        rules: [
          {
            id: 'r9',
            active: true,
            visible: false,
            require: 'all',
            conditions: [],
            actions: [{ op: 'raw', tokens: ['SetLandspace', '40', '60', 'tree', '1'] }],
          },
        ],
      },
    ],
    unparsed: [
      { section: WEATHER_SECTION, key: 'weather', values: ['bad'], at: 1 },
      { section: WEATHER_SECTION, key: 'weather', values: ['worse'], at: 3 },
      { section: START_POSITIONS_SECTION, key: 'startposition', values: ['0', '12', '14'] },
      { section: START_POSITIONS_SECTION, key: 'startposition', values: ['1', '150', '14'] },
      { section: START_POSITIONS_SECTION, key: 'startposition', values: ['2', 'here'] },
    ],
  });
}

type Path = readonly (string | number)[];
/** The coordinate pairs the format's documents hold a node in. */
const PAIRS = [
  ['hx', 'hy'],
  ['x', 'y'],
  ['spawnX', 'spawnY'],
] as const;

/** Every node of `value`, found by its shape: an object holding a whole number under both keys of a
 *  coordinate pair, wherever it lies. */
function nodesIn(
  value: unknown,
  path: Path = [],
): { readonly path: Path; readonly keys: readonly string[] }[] {
  if (Array.isArray(value)) return value.flatMap((item, at) => nodesIn(item, [...path, at]));
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Readonly<Record<string, unknown>>;
  const own = PAIRS.filter(([x, y]) => Number.isInteger(record[x]) && Number.isInteger(record[y])).map(
    (keys) => ({ path, keys }),
  );
  return [...own, ...Object.entries(record).flatMap(([key, inner]) => nodesIn(inner, [...path, key]))];
}

const pathOf = (path: Path) => path.map((part) => (typeof part === 'number' ? '#' : part)).join('.');

function valueAt(root: unknown, path: Path): Readonly<Record<string, number>> {
  let at: unknown = root;
  for (const part of path) at = (at as Readonly<Record<string | number, unknown>>)[part];
  return at as Readonly<Record<string, number>>;
}

describe('moved script', () => {
  it('finds a node in every place the script holds one, by its shape', () => {
    const shapes = new Set(nodesIn(everyNode()).map(({ path, keys }) => `${pathOf(path)} ${keys.join(',')}`));
    expect([...shapes].sort()).toEqual([
      'modules.heroes.placed.# x,y',
      'modules.siege.attacks.targets.# x,y',
      'modules.siege.attacks.targets.#.landings.# spawnX,spawnY',
      'modules.siege.attacks.targets.#.landings.# x,y',
      'modules.siege.porters x,y',
      'modules.siege.stronghold x,y',
      'places.# hx,hy',
      'start.weather.#.max hx,hy',
      'start.weather.#.min hx,hy',
      'units.# hx,hy',
    ]);
  });

  it('moves every node a growth keeps by two nodes a cell, and nothing else', () => {
    const script = everyNode();
    for (const anchor of ['se', 'c', 'nw', 's'] as const) {
      const frame = resizeFrame(SIZE, { width: SIZE.width + 13, height: SIZE.height + 14, anchor });
      const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));
      const [dx, dy] = [frame.west * HALF_CELLS_PER_CELL, frame.north * HALF_CELLS_PER_CELL];
      const back = structuredClone(moved) as { -readonly [Key in keyof ScriptDocument]: ScriptDocument[Key] };
      for (const { path, keys } of nodesIn(script)) {
        const [x, y] = keys;
        const node = valueAt(script, path);
        const there = valueAt(back, path) as Record<string, number>;
        if (x === undefined || y === undefined) throw new Error('a pair of keys');
        expect([there[x], there[y]], `${pathOf(path)}`).toEqual([(node[x] ?? 0) + dx, (node[y] ?? 0) + dy]);
        there[x] = node[x] ?? 0;
        there[y] = node[y] ?? 0;
      }
      const positions = (unparsed: ScriptDocument['unparsed']) =>
        unparsed.map((line) => (line.section === START_POSITIONS_SECTION ? line.values : []));
      expect(positions(moved.unparsed)).toEqual([
        [],
        [],
        ['0', String(12 + dx), String(14 + dy)],
        ['1', String(150 + dx), String(14 + dy)],
        ['2', 'here'],
      ]);
      back.unparsed = script.unparsed;
      expect(back).toEqual(script);
      expect(lost).toMatchObject({
        units: [],
        places: [],
        links: 0,
        siege: null,
        heroes: null,
        startPositions: 0,
      });
      expect(lost.weather).toEqual({ clipped: 0, removed: 0 });
    }
  });

  it('keeps a weather area that reaches an edge at the edge on every side a growth adds to', () => {
    // As the original stores a whole-map area: from the first node to one past the last.
    const whole = {
      weather: 'rain',
      min: { hx: 0, hy: 0 },
      max: { hx: 160, hy: 140 },
      density: 5000,
    } as const;
    const script = ScriptDocument.parse({
      ...everyNode(),
      start: { ...everyNode().start, weather: [whole] },
    });
    for (const anchor of ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'] as const) {
      const frame = resizeFrame(SIZE, { width: SIZE.width + 5, height: SIZE.height + 4, anchor });
      const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));
      expect(lost.weather, anchor).toEqual({ clipped: 0, removed: 0 });
      expect(moved.start.weather, anchor).toEqual([{ ...whole, max: { hx: 170, hy: 148 } }]);
    }
    // A crop cuts it down on the sides it takes, and it still reaches every edge.
    const frame = resizeFrame(SIZE, { width: 70, height: 70, anchor: 'e' });
    const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));
    expect(lost.weather).toEqual({ clipped: 1, removed: 0 });
    expect(moved.start.weather).toEqual([{ ...whole, max: { hx: 140, hy: 140 } }]);
  });

  it('cuts down only a weather area the frame cuts and moves one within the map whole', () => {
    const inner = {
      weather: 'snow',
      min: { hx: 4, hy: 6 },
      max: { hx: 150, hy: 130 },
      density: 5000,
    } as const;
    const script = ScriptDocument.parse({
      ...everyNode(),
      start: { ...everyNode().start, weather: [inner] },
    });
    const grown = resizeFrame(SIZE, { width: SIZE.width + 5, height: SIZE.height, anchor: 'e' });
    expect(movedScript(script, SIZE, grown, nodeShift(grown)).script.start.weather).toEqual([
      { ...inner, min: { hx: 14, hy: 6 }, max: { hx: 160, hy: 130 } },
    ]);
    // Three cells off the west take the area's first two node columns.
    const cut = resizeFrame(SIZE, { width: SIZE.width - 3, height: SIZE.height, anchor: 'e' });
    const { script: moved, lost } = movedScript(script, SIZE, cut, nodeShift(cut));
    expect(lost.weather).toEqual({ clipped: 1, removed: 0 });
    expect(moved.start.weather).toEqual([{ ...inner, min: { hx: 0, hy: 6 }, max: { hx: 144, hy: 130 } }]);
  });

  it('takes out exactly what a crop cuts off, with every field that names it emptied', () => {
    const script = everyNode();
    // Keeps nodes 0..119 both ways.
    const frame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'nw' });
    const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));

    expect(lost.units.map((unit) => unit.id)).toEqual(['u3', 'u4', 'u5', 'u6']);
    expect(moved.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u7']);
    // u1's home u6 and vehicle u5 go, and both family links with u3.
    expect(lost.links).toBe(4);
    expect(moved.units[0]).toMatchObject({ attachedTo: ['u2'] });
    expect(moved.units[0]).not.toHaveProperty('crews');
    expect(moved.families).toEqual([]);

    expect(lost.places.map(({ place, rules, planFields }) => [place.id, rules, planFields])).toEqual([
      ['a1', ['r2'], 0],
      ['sq1', ['r5'], 0],
    ]);
    expect(moved.places.map((place) => place.id)).toEqual(['p1', 'a2']);
    const lines = moved.folders.flatMap((folder) => folder.rules.flatMap((rule) => rule.conditions));
    expect(lines).toContainEqual({ op: 'FindPosByHumans', people: 'g1', area: null });

    expect(lost.weather).toEqual({ clipped: 1, removed: 1 });
    expect(moved.start.weather.map((area) => [area.weather, area.max])).toEqual([
      ['rain', { hx: 20, hy: 20 }],
      ['snow', { hx: 119, hy: 110 }],
    ]);
    // The line kept after the removed third area moves up with the areas after it.
    expect(moved.unparsed.filter((line) => line.section === WEATHER_SECTION).map((line) => line.at)).toEqual([
      1, 2,
    ]);

    expect(lost.siege).toEqual({ off: false, targets: 1, landings: 1, porters: true });
    const siege = moved.modules.siege;
    expect(siege?.attacks.targets.map((target) => [target.seat, target.landings.length])).toEqual([[0, 1]]);
    expect(siege).not.toHaveProperty('porters');
    expect(lost.heroes).toEqual({ removed: 1, off: false });
    expect(moved.modules.heroes?.placed.map((hero) => hero.seat)).toEqual([1]);
    expect(lost.startPositions).toBe(1);
    expect(ScriptDocument.safeParse(moved).success).toBe(true);
  });

  it('switches the siege off with its stronghold and the heroes off with their last hero', () => {
    const script = everyNode();
    const frame: ResizeFrame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'se' });
    // Keeps nodes 40..159 across and 20..139 down.
    const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));
    expect(lost.siege).toMatchObject({ off: false });
    const heroless = ScriptDocument.parse({
      ...script,
      modules: {
        ...script.modules,
        siege: { ...script.modules.siege, stronghold: { ...script.modules.siege?.stronghold, x: 2 } },
      },
    });
    const cut = movedScript(heroless, SIZE, frame, nodeShift(frame));
    expect(cut.lost.siege).toMatchObject({ off: true });
    expect(cut.script.modules).not.toHaveProperty('siege');
    expect(lost.heroes).toBeNull();
    const northWest = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'nw' });
    const lone = ScriptDocument.parse({
      ...script,
      modules: { heroes: { placed: script.modules.heroes?.placed.slice(1) } },
    });
    const gone = movedScript(lone, SIZE, northWest, nodeShift(northWest));
    expect(gone.lost.heroes).toEqual({ removed: 1, off: true });
    expect(gone.script.modules).toEqual({});
    expect(moved.units.every((unit) => unit.hx >= 0 && unit.hy >= 0)).toBe(true);
  });
});

describe('moved marks', () => {
  it('moves a mark on a cell of the resized scope and drops one on a cell cut off', () => {
    const meta = MetaDocument.parse({
      ...openedFixture().map.meta,
      intended: [
        { check: 'terrain.x', subject: `/cell${2 * SIZE.width + 3}` },
        { check: 'terrain.x', subject: `/cell${65 * SIZE.width + 3}` },
        { check: 'terrain.x', subject: 's1/cell5' },
        { check: 'rules.x', subject: '/r1' },
      ],
    });
    const frame = resizeFrame(SIZE, { width: 61, height: 60, anchor: 'nw' });
    const { meta: moved, removed } = movedMarks(meta, null, SIZE, frame);
    expect(removed).toBe(1);
    expect(moved.intended.map((mark) => mark.subject)).toEqual([`/cell${2 * 61 + 3}`, 's1/cell5', '/r1']);
  });
});
