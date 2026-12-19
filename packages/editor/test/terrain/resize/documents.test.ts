import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { nodeShift, resizeFrame } from '../../../src/model/index.js';
import { movedMarks, movedScript } from '../../../src/terrain/resize/documents.js';
import { editorDocument } from '../../fixtures/map.js';
import { rulesScript } from '../../fixtures/rules.js';
import { movedApart, nodesIn, pathOf } from '../../support/node-walk.js';

/** The map the script stands on: 160 x 140 nodes. */
const SIZE = { width: 80, height: 70 } as const;

/**
 * The rules script with a node in every place the format's script holds one, on a map of `SIZE`: its
 * four places, seat nodes of a point and an area each seat has one of, two routes, units of every kind
 * with family, home, workplace and crew links, and three weather areas.
 */
function everyNode(): ScriptDocument {
  const base = rulesScript();
  const person = { kind: 'person', seat: 0, profession: 'carrier' } as const;
  return ScriptDocument.parse({
    ...base,
    units: [
      {
        id: 'u1',
        ...person,
        hx: 2,
        hy: 2,
        group: 'gp200',
        home: 'u6',
        work: 'u2',
        crews: { vehicle: 'u5' },
      },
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
      { id: 'u3', ...person, hx: 150, hy: 6 },
      { id: 'u4', kind: 'animal', hx: 10, hy: 130, seat: 'wild', species: 'sheep' },
      { id: 'u5', kind: 'vehicle', hx: 140, hy: 130, seat: 0, vehicleType: 'handcart' },
      { id: 'u6', kind: 'building', hx: 100, hy: 125, seat: 0, houseType: 'viking home', set: 'viking' },
      { id: 'u7', kind: 'signpost', hx: 50, hy: 60, seat: 0 },
    ],
    families: [
      { kind: 'couple', woman: 'u3', man: 'u1' },
      { kind: 'child', child: 'u1', mother: 'u3' },
    ],
    places: [
      {
        id: 'p1',
        kind: 'point',
        hx: 10,
        hy: 12,
        label: 'Plaża',
        perSeat: true,
        seatNodes: [
          { seat: 1, hx: 20, hy: 14 },
          { seat: 2, hx: 150, hy: 12 },
        ],
      },
      { id: 'a1', kind: 'area', hx: 130, hy: 22, range: 5, label: 'Wioska' },
      {
        id: 'a2',
        kind: 'area',
        hx: 30,
        hy: 32,
        range: 8,
        perSeat: true,
        seatNodes: [{ seat: 0, hx: 140, hy: 100 }],
      },
      { id: 'sq1', kind: 'square', hx: 40, hy: 135, range: 6 },
      {
        id: 'rt1',
        kind: 'route',
        nodes: [
          { hx: 4, hy: 8 },
          { hx: 60, hy: 40 },
          { hx: 150, hy: 40 },
          { hx: 100, hy: 100 },
        ],
      },
      {
        id: 'rt2',
        kind: 'route',
        nodes: [
          { hx: 10, hy: 130 },
          { hx: 100, hy: 30 },
          { hx: 140, hy: 90 },
        ],
      },
    ],
    start: {
      ...base.start,
      weather: [
        { kind: 'rain', min: { hx: 10, hy: 10 }, max: { hx: 20, hy: 20 }, density: 5000 },
        { kind: 'snow', min: { hx: 100, hy: 100 }, max: { hx: 130, hy: 110 }, density: 10_000 },
        { kind: 'sand', min: { hx: 125, hy: 125 }, max: { hx: 158, hy: 138 }, density: 2500 },
      ],
    },
  });
}

describe('moved script', () => {
  it('finds a node in every place the script holds one, by its shape', () => {
    const shapes = new Set(nodesIn(everyNode()).map(({ path, keys }) => `${pathOf(path)} ${keys.join(',')}`));
    expect([...shapes].sort()).toEqual([
      'places.# hx,hy',
      'places.#.nodes.# hx,hy',
      'places.#.seatNodes.# hx,hy',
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
      expect(movedApart(script, moved, dx, dy), anchor).toBeNull();
      expect(lost).toMatchObject({ units: [], places: [], links: 0 });
      expect(lost.weather).toEqual({ clipped: 0, removed: 0 });
    }
  });

  it('keeps a weather area that reaches an edge at the edge on every side a growth adds to', () => {
    // As the original stores a whole-map area: from the first node to one past the last.
    const whole = {
      kind: 'rain',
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
      kind: 'snow',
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
    expect(moved.units[0]).toMatchObject({ work: 'u2' });
    expect(moved.units[0]).not.toHaveProperty('home');
    expect(moved.units[0]).not.toHaveProperty('crews');
    expect(moved.families).toEqual([]);

    // rt2 keeps one node, fewer than a route leads through.
    expect(lost.places.map(({ place, rules, planFields }) => [place.id, rules, planFields])).toEqual([
      ['a1', ['r2'], 0],
      ['sq1', ['r5'], 0],
      ['rt2', [], 0],
    ]);
    expect(moved.places.map((place) => place.id)).toEqual(['p1', 'a2', 'rt1']);
    // A seat node cut off goes, its seat standing on the place's node; the last one takes the list.
    expect(moved.places[0]).toMatchObject({ perSeat: true, seatNodes: [{ seat: 1, hx: 20, hy: 14 }] });
    expect(moved.places[1]).toMatchObject({ perSeat: true });
    expect(moved.places[1]).not.toHaveProperty('seatNodes');
    expect(moved.places[2]).toMatchObject({
      nodes: [
        { hx: 4, hy: 8 },
        { hx: 60, hy: 40 },
        { hx: 100, hy: 100 },
      ],
    });
    const lines = moved.folders.flatMap((folder) => folder.rules.flatMap((rule) => rule.conditions));
    expect(lines).toContainEqual({ kind: 'groupInArea', group: 'gp200', area: null });

    expect(lost.weather).toEqual({ clipped: 1, removed: 1 });
    expect(moved.start.weather.map((area) => [area.kind, area.max])).toEqual([
      ['rain', { hx: 20, hy: 20 }],
      ['snow', { hx: 119, hy: 110 }],
    ]);
    expect(ScriptDocument.safeParse(moved).success).toBe(true);
  });

  it('moves on a route with nodes the old map did not hold, counted once as a stray', () => {
    const base = everyNode();
    const stray = {
      id: 'rt3',
      kind: 'route',
      nodes: [
        { hx: 170, hy: 10 },
        { hx: 180, hy: 10 },
        { hx: 5, hy: 5 },
      ],
    } as const;
    const script = ScriptDocument.parse({ ...base, places: [...base.places, stray] });
    const frame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'nw' });
    const { script: moved, strayPlaces } = movedScript(script, SIZE, frame, nodeShift(frame));
    expect(strayPlaces).toBe(1);
    expect(moved.places.at(-1)).toEqual(stray);
  });

  it('takes the offers of a group of buildings the crop leaves without a building, and says how many', () => {
    const base = everyNode();
    const offer = { give: { good: 'wood', amount: 1 }, take: { good: 'iron', amount: 1 } };
    // u6, the home the crop cuts off, is the one building of a trading group.
    const script = ScriptDocument.parse({
      ...base,
      groups: [...base.groups, { id: 'gb90', kind: 'buildings', trades: [offer, offer] }],
      units: base.units.map((unit) => (unit.id === 'u6' ? { ...unit, group: 'gb90' } : unit)),
    });
    const frame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'nw' });
    const { script: moved, lost } = movedScript(script, SIZE, frame, nodeShift(frame));
    expect(lost.offers).toBe(2);
    expect(moved.groups.find((group) => group.id === 'gb90')).toEqual({
      id: 'gb90',
      kind: 'buildings',
    });
  });
});

describe('moved marks', () => {
  it('moves a mark on a cell of the resized scope and drops one on a cell cut off', () => {
    const cell = (at: number) => ({ kind: 'cell', cell: at }) as const;
    const editor = {
      ...editorDocument(),
      intended: [
        { check: 'terrain.x', target: cell(2 * SIZE.width + 3) },
        { check: 'terrain.x', target: cell(65 * SIZE.width + 3) },
        { check: 'terrain.x', subMap: 's1' as const, target: cell(5) },
        { check: 'rules.x', target: { kind: 'id', id: 'r1' } as const },
      ],
    };
    const frame = resizeFrame(SIZE, { width: 61, height: 60, anchor: 'nw' });
    const { editor: moved, removed } = movedMarks(editor, null, SIZE, frame);
    expect(removed).toBe(1);
    expect(moved.intended.map((mark) => mark.target)).toEqual([
      cell(2 * 61 + 3),
      cell(5),
      { kind: 'id', id: 'r1' },
    ]);
  });
});
