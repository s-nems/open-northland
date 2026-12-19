import type { MapNode } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  brushNodes,
  type EraserMarks,
  eraseObjects,
  eraserMarks,
  type LandscapeKind,
  type ObjectFilter,
} from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import type { Tile } from '@open-northland/world-view/picking';
import { type ClientPoint, createBrushInput } from '../../../brush/brush-input.js';
import { brushOutlineShape, type OutlineShape } from '../../../brush/outline.js';
import { stampSpacing, stampsAlong } from '../../../brush/path.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { LARGER_KEY, SMALLER_KEY } from '../../../shell/keys.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import { askAboutGroups } from '../group-question.js';
import type { ObjectsMap } from '../map.js';

/** What „Gumka” erases with now. */
export interface EraserOptions {
  readonly filter: ObjectFilter;
  /** The brush's width in cells. */
  readonly size: number;
}

/** What the right button erases with under „Postaw”: the section of the chosen kind and the brush placing
 *  sows with. */
export interface OppositeEraser extends EraserOptions {
  /** Whether a click takes the object drawn under the pointer, as placing singly aims at one, in place
   *  of the brush's stamp round the node there. */
  readonly aimsAtObject: boolean;
}

export interface EraseToolDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  /** Every landscape kind of the content by name, which the filter reads the section of. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  readonly map: ObjectsMap;
  readonly options: () => EraserOptions;
  /** Whether the stage is open with „Gumka” chosen, and nothing else holds the keys. */
  readonly erases: () => boolean;
  /** What the right button erases with while „Postaw” holds the left; null while it erases nothing. */
  readonly opposite: () => OppositeEraser | null;
  readonly toast: (text: string) => void;
  /** Whether a building of `house` is a headquarters, which a removal asks about. */
  readonly isHeadquarters: HeadquartersTest;
  /** The question about groups closed: the keyboard goes back to the panel, never the page. */
  readonly keyboardBack: () => void;
}

/** „Gumka” on the map: the brush's outline under the pointer and the strokes of the left button, and
 *  the strokes of the right button under „Postaw”. */
export interface EraseTool {
  /** The node under the pointer, or null off the map. */
  hover(node: Tile | null): void;
  /** The tool was chosen or put away, or the stage opened or closed: the outline and the mouse line
   *  follow. */
  refresh(): void;
  dispose(): void;
}

/**
 * „Gumka”: a drag marks the objects under the brush that the filter takes, a building
 * by its walls too, each crossed out in red until the button comes up; the release takes them off as one
 * undo step, ground left as it is, after asking about the units a rule's group holds and the links and
 * offers that go with them. Esc and the right button take the marks back
 * and erase nothing. The brush stamps on the nodes the pointer passes, so a brush one cell wide takes
 * the object of one node. Under „Postaw” the right button erases the same way what the left places; a
 * click of it placing singly takes the object drawn under the pointer, as the pipette picks it.
 */
export function createEraseTool(deps: EraseToolDeps): EraseTool {
  const { model, scope, map } = deps;
  const words = deps.words.objects;
  const { terrain } = scope;
  let hovered: MapNode | null = null;
  let marks: EraserMarks | null = null;
  /** Whether the outline is shown, so a tool that is put away hides it once and then leaves it be. */
  let outlined = false;

  const shapeOf = (): OutlineShape => brushOutlineShape({ size: deps.options().size, shape: 'circle' });
  const sizeKeys: ToolHint = {
    inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }],
    does: words.mouse.brushSize,
  };
  const refresh = (): void => {
    const erases = deps.erases();
    if (erases) map.setMouse({ left: words.mouse.erases, keys: [sizeKeys] });
    else if (deps.opposite() === null) input.end();
    const shown = erases && !map.armed() && hovered !== null;
    if (shown || outlined) map.outline(shown ? hovered : null, shapeOf());
    outlined = shown;
  };
  const marksOf = (filter: ObjectFilter): EraserMarks =>
    eraserMarks(scope, deps.kinds, filter, (node) => map.buildingOn(node));
  const erase = (marked: EraserMarks): void => {
    const step = (count: number) =>
      ({ name: { key: 'objects.steps.erase', params: { count } }, stage: 'objects' }) as const;
    askAboutGroups({
      words: deps.words,
      scope,
      language: model.meta.language,
      objects: marked.marked,
      action: 'remove',
      isHeadquarters: deps.isHeadquarters,
      scale: map.scale(),
      confirmed(erased, count) {
        eraseObjects(model, deps.history, scope.subMap, erased, step(count));
      },
      closed() {
        map.marks.erasing(null);
        deps.keyboardBack();
      },
      count: marked.count,
    });
  };
  /** A right click placing singly: the landscape object drawn under the pointer, or what stands on the
   *  node there, of the chosen section. */
  const eraseUnder = (client: ClientPoint): void => {
    const options = deps.opposite();
    if (options === null) return;
    for (const at of [map.objectAt(client.x, client.y), map.nodeAt(client.x, client.y)]) {
      if (at === null) continue;
      const under = marksOf(options.filter);
      under.mark(brushNodes(terrain, { hx: at.col, hy: at.row }, options.size));
      if (under.count === 0) continue;
      map.marks.erasing(under.where);
      erase(under);
      return;
    }
  };
  const input = createBrushInput({
    canvas: map.canvas,
    // The brush stamps on the nodes of the lattice, as the objects stand on them.
    vertexAt(clientX, clientY) {
      const node = map.nodeAt(clientX, clientY);
      return node === null ? null : { column: node.col, row: node.row };
    },
    spaceGrabs: () => map.spaceGrabs(),
    paints: (button) => (button === 'main' ? deps.erases() && !map.armed() : deps.opposite() !== null),
    pick: () => {},
    begin(button) {
      const options = button === 'main' ? deps.options() : deps.opposite();
      if (options === null) return null;
      const { filter, size } = options;
      const open = marksOf(filter);
      marks = open;
      // The brush's stamp spacing counted in nodes, half the way it counts in vertices, so a drag of a
      // brush one cell wide misses no node.
      const spacing = stampSpacing(size);
      return {
        stroke: {
          end() {
            marks = null;
            if (open.count === 0) {
              map.marks.erasing(null);
              return;
            }
            erase(open);
          },
          cancel() {
            marks = null;
            map.marks.erasing(null);
          },
        },
        stamp(at) {
          open.mark(brushNodes(terrain, { hx: at.column, hy: at.row }, size));
          map.marks.erasing(open.where);
        },
        along: (from, to) => stampsAlong(from, to, spacing),
        reachesPointer: true,
        repeatMs: null,
      };
    },
    stroking(state) {
      if (state === 'cancelled') deps.toast(words.eraser.cancelled);
    },
    clickOf: (button) =>
      button === 'opposite' && deps.opposite()?.aimsAtObject === true ? eraseUnder : null,
  });
  return {
    hover(node) {
      const next = node === null ? null : { hx: node.col, hy: node.row };
      if (next?.hx === hovered?.hx && next?.hy === hovered?.hy) return;
      hovered = next;
      refresh();
    },
    refresh,
    dispose() {
      input.dispose();
      if (marks !== null) map.marks.erasing(null);
    },
  };
}
