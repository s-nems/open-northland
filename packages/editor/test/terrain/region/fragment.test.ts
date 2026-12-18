import {
  editorDocumentSuffix,
  readMapDocuments,
  storedMapOf,
  transitionRef,
} from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import {
  type EditorTerrain,
  type MapModel,
  openMapModel,
  placedBox,
  placeNear,
  type Region,
  readEditorDocument,
} from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import {
  commitRegionEdit,
  copyRegion,
  fragmentMap,
  fragmentRegion,
  fragmentTexts,
  planRegionEdit,
} from '../../../src/terrain/index.js';
import { OVERLAY_REACH } from '../../../src/terrain/transition-rule.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { isHeadquarters, REGION_BOX, regionMap } from '../../support/region-map.js';
import { STORED_STAMP } from '../../support/save-stamps.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const FRAGMENT_ID = '0b0e6a3c-4f52-4c1e-9d7a-3f1c2a5b6d7e';
const PACK = 'a'.repeat(64);
/** A place on the meadow south-east of the region, clear of it. */
const ELSEWHERE = { hx: 80, hy: 90 } as const;
const OVERLAY_LANES = ['transitionsA1', 'transitionsA2', 'transitionsB1', 'transitionsB2'] as const;
/** How far in from the border of a pasted fragment the carrier's edge can change an overlay, in cells:
 *  the rule's reach from the cells next to the border. */
const BORDER_CELLS = OVERLAY_REACH + 1;

/** The fragment of `region`, copied on `source`, as a store holds it and reads it back. */
function stored(region: Region, source: MapModel): MapModel {
  const stamp = { id: FRAGMENT_ID, made: STORED_STAMP, pack: PACK, title: { eng: 'Island' } };
  const carrier = fragmentMap(region, RULES, { stamp, language: 'eng', seats: source.main.script.seats });
  if ('refused' in carrier) throw new Error(`refused: ${carrier.refused}`);
  const texts = fragmentTexts(carrier, stamp);
  const documents = readMapDocuments({ copy: 'whole', ...storedMapOf(texts), assets: new Map() });
  if ('stage' in documents) throw new Error(`unreadable at ${documents.stage}`);
  const editor = readEditorDocument(texts.get(editorDocumentSuffix(null)) ?? '');
  if (editor.kind !== 'read') throw new Error(`editor document ${editor.reason}`);
  return openMapModel({ ...documents, editor: editor.document });
}

/** `region` pasted with its objects near {@link ELSEWHERE} on a new region map, and the cells it took. */
function pasted(region: Region): { readonly terrain: EditorTerrain; readonly box: CellBox } {
  const { model, history } = regionMap(RULES);
  const to = placeNear(region, ELSEWHERE.hx, ELSEWHERE.hy);
  const edit = planRegionEdit(model, null, { region, from: null, to, objects: true }, RULES, isHeadquarters);
  if ('refused' in edit) throw new Error(`refused: ${edit.refused}`);
  commitRegionEdit(model, history, RULES, edit);
  return { terrain: model.main.terrain, box: placedBox(region, to) };
}

/** Each lane of `terrain` with its indexes read as the names they stand for, so two terrains whose
 *  dictionaries list the same names in another order compare equal. */
function named({ lanes, names }: EditorTerrain): Record<string, readonly (string | number)[]> {
  const overlay = (value: number): string => {
    const ref = transitionRef(value);
    return ref === undefined ? '' : `${names.transitions[ref.record]} ${ref.pair}`;
  };
  const readers: Partial<Record<keyof typeof lanes, (value: number) => string | number>> = {
    materials: (value) => names.materials[value] ?? value,
    groundA: (value) => names.patterns[value] ?? value,
    groundB: (value) => names.patterns[value] ?? value,
    objectType: (value) => names.objects[value] ?? value,
    roadKind: (value) => names.roadKinds[value] ?? value,
    ...Object.fromEntries(OVERLAY_LANES.map((lane) => [lane, overlay])),
  };
  return Object.fromEntries(
    Object.entries(lanes).map(([lane, values]) => {
      const read = readers[lane as keyof typeof lanes] ?? ((value: number) => value);
      return [lane, Array.from(values as ArrayLike<number>, read)];
    }),
  );
}

describe('a saved fragment', () => {
  it('pastes as the region it was saved from, but for the overlays the rule lays along its border', () => {
    const source = regionMap(RULES).model;
    const region = copyRegion(source.main, REGION_BOX, RULES);
    const back = fragmentRegion(stored(region, source), RULES);
    if (back === null) throw new Error('the carrier names no fragment');
    expect({ columns: back.columns, rows: back.rows, shift: back.shift }).toEqual({
      columns: region.columns,
      rows: region.rows,
      shift: region.shift,
    });
    expect(back.units.map(({ at, unit }) => [at, unit.kind, unit.seat])).toEqual(
      region.units.map(({ at, unit }) => [at, unit.kind, unit.seat]),
    );
    expect(back.families).toHaveLength(region.families.length);
    expect(back.fish).toEqual(region.fish);

    const [first, second] = [pasted(region), pasted(back)];
    const [one, two] = [named(first.terrain), named(second.terrain)];
    for (const lane of Object.keys(one)) {
      if (OVERLAY_LANES.some((overlay) => overlay === lane)) continue;
      expect(two[lane], lane).toEqual(one[lane]);
    }
    // The carrier's edge is where the rule answered for the border: an overlay differs only near the
    // pasted cells' edge, never further in.
    const { box } = first;
    const { width } = first.terrain;
    const inside = (cell: number): boolean => {
      const [column, row] = [cell % width, Math.floor(cell / width)];
      return (
        column >= box.minCol + BORDER_CELLS &&
        column <= box.maxCol - BORDER_CELLS &&
        row >= box.minRow + BORDER_CELLS &&
        row <= box.maxRow - BORDER_CELLS
      );
    };
    for (const lane of OVERLAY_LANES) {
      const differing = (one[lane] ?? []).flatMap((value, cell) =>
        value === two[lane]?.[cell] ? [] : [cell],
      );
      expect(differing.filter(inside), lane).toEqual([]);
    }
  });

  it('is none on a map whose editor document names no cells, or cells the map lacks', () => {
    const { model } = regionMap(RULES);
    expect(fragmentRegion(model, RULES)).toBeNull();
    const { width, height } = model.main.terrain;
    model.setEditor({ ...model.editor, fragment: { cell: 1, width, height } }, []);
    expect(fragmentRegion(model, RULES)).toBeNull();
  });

  it('keeps a first row that sat half a cell east on an odd row of its carrier', () => {
    const source = regionMap(RULES).model;
    const odd = copyRegion(source.main, REGION_BOX, RULES);
    const even = copyRegion(source.main, { ...REGION_BOX, minRow: REGION_BOX.minRow + 1 }, RULES);
    expect([odd.shift, even.shift]).toEqual([1, 0]);
    expect(stored(odd, source).editor.fragment).toEqual({
      cell: odd.columns,
      width: odd.columns,
      height: odd.rows,
    });
    expect(stored(even, source).editor.fragment).toEqual({ cell: 0, width: even.columns, height: even.rows });
  });
});
