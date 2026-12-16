import { type MapNode, NEUTRAL_TINT } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import { beginObjectTintStroke, brushNodes, nodeIndex } from '@open-northland/editor/objects';
import { tintColour } from '@open-northland/map-format';
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { createBrushInput } from '../../../brush/brush-input.js';
import { brushOutlineShape, type OutlineShape } from '../../../brush/outline.js';
import { stampSpacing, stampsAlong } from '../../../brush/path.js';
import { ALT_NAME, LARGER_KEY, SMALLER_KEY } from '../../../shell/keys.js';
import type { MapPick, MapPress } from '../../../shell/map/armed.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import type { ObjectsMap } from '../map.js';

/** What „Barwa” tints with now. */
export interface ObjectTintOptions {
  /** The tint colour, `NEUTRAL_TINT` for „Bez barwy”. */
  readonly colour: number;
  /** The brush's width in cells. */
  readonly size: number;
}

export interface ObjectTintToolDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly map: ObjectsMap;
  readonly options: () => ObjectTintOptions;
  /** Whether the stage is open with „Barwa” chosen, and nothing else holds the keys. */
  readonly tints: () => boolean;
  /** Alt + click took the tint of an object: „Barwa” paints with it from now on. */
  readonly took: (colour: number) => void;
  /** Alt + click, or „Próbnik”, landed on an object of the kind `name`: the swatches show on it. */
  readonly sampled: (name: string) => void;
  /** A stroke tinted with `colour`, which joins „Ostatnie”. */
  readonly began: (colour: number) => void;
  readonly toast: (text: string) => void;
}

/** „Barwa” on the map: the brush's outline under the pointer and the strokes of the left button. */
export interface ObjectTintTool {
  /** The node under the pointer, or null off the map. */
  hover(node: Tile | null): void;
  /** The tool was chosen or put away, or the stage opened or closed: the outline and the mouse line
   *  follow. */
  refresh(): void;
  /** „Próbnik”: the next click on the map shows the swatches on the kind of the object drawn there, else
   *  of the one on the node; the tint held stays. */
  armSampler(): void;
  /** „Próbnik” leaves with its tool: the map stops waiting for its click. */
  putSamplerAway(): void;
  dispose(): void;
}

/**
 * „Barwa” of Obiekty: a drag tints every landscape object whose node the brush passes with the chosen
 * colour, „Bez barwy” taking a tint off, as one undo step; Esc takes the
 * stroke back. Alt + click takes the tint of the object drawn under the pointer, else of the one on the
 * node there, and shows the swatches on its kind.
 */
export function createObjectTintTool(deps: ObjectTintToolDeps): ObjectTintTool {
  const { map, scope } = deps;
  const words = deps.words.objects;
  const { terrain } = scope;
  let hovered: MapNode | null = null;
  let outlined = false;
  /** Where the last press began, which Alt + click reads the object drawn there from. */
  let pressed: { readonly x: number; readonly y: number } | null = null;
  /** The pick „Próbnik” armed the map with while the map waits for it. */
  let sampler: MapPick | null = null;

  const shapeOf = (): OutlineShape => brushOutlineShape({ size: deps.options().size, shape: 'circle' });
  const keys = (): readonly ToolHint[] => [
    { inputs: [{ key: ALT_NAME }, { joint: '+' }, { mouse: 'left' }], does: words.mouse.pickTint },
    { inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }], does: words.mouse.brushSize },
  ];
  const refresh = (): void => {
    const tints = deps.tints();
    if (tints) {
      const untints = deps.options().colour === NEUTRAL_TINT;
      map.setMouse({ left: untints ? words.mouse.untints : words.mouse.tints, keys: keys() });
    } else input.end();
    const shown = tints && !map.armed() && hovered !== null;
    if (shown || outlined) map.outline(shown ? hovered : null, shapeOf());
    outlined = shown;
  };
  /** The node of the object drawn at `press`, else node `at`. */
  const pickedNode = (at: MapNode, press: { readonly x: number; readonly y: number } | null): number => {
    const drawn = press === null ? null : map.objectAt(press.x, press.y);
    const node = drawn ?? { col: at.hx, row: at.hy };
    return nodeIndex(terrain, node.col, node.row);
  };
  /** The kind of the object on `node`; when there is none, `none` is said to the author. */
  const kindOn = (node: number, none: string): string | null => {
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    if (name !== undefined) return name;
    deps.toast(none);
    return null;
  };
  const input = createBrushInput({
    canvas: map.canvas,
    // The brush stamps on the nodes of the lattice, as the objects stand on them.
    vertexAt(clientX, clientY) {
      pressed = { x: clientX, y: clientY };
      const node = map.nodeAt(clientX, clientY);
      return node === null ? null : { column: node.col, row: node.row };
    },
    spaceGrabs: () => map.spaceGrabs(),
    paints: (button) => button === 'main' && deps.tints() && !map.armed(),
    pick(at) {
      const node = pickedNode({ hx: at.column, hy: at.row }, pressed);
      const name = kindOn(node, words.tint.noObject);
      if (name === null) return;
      deps.sampled(name);
      const colour = terrain.lanes.objectTint[node] ?? NEUTRAL_TINT;
      if (colour === NEUTRAL_TINT) deps.toast(words.tint.noTint);
      else deps.took(colour);
    },
    begin() {
      const { colour, size } = deps.options();
      const name =
        colour === NEUTRAL_TINT
          ? { key: 'objects.steps.untint', params: {} }
          : { key: 'objects.steps.tint', params: { colour: tintColour(colour) } };
      const stroke = beginObjectTintStroke(deps.model, deps.history, scope.subMap, colour, name);
      if (colour !== NEUTRAL_TINT) deps.began(colour);
      // The brush's stamp spacing counted in nodes, half the way it counts in vertices, so a drag of a
      // brush one cell wide misses no node.
      const spacing = stampSpacing(size);
      return {
        stroke,
        stamp: (at) => stroke.stamp(brushNodes(terrain, { hx: at.column, hy: at.row }, size)),
        along: (from, to) => stampsAlong(from, to, spacing),
        reachesPointer: true,
        repeatMs: null,
      };
    },
    stroking(state) {
      if (state === 'cancelled') deps.toast(words.tint.cancelled);
    },
  });
  return {
    hover(node) {
      const next = node === null ? null : { hx: node.col, hy: node.row };
      if (next?.hx === hovered?.hx && next?.hy === hovered?.hy) return;
      hovered = next;
      refresh();
    },
    refresh,
    armSampler() {
      const sample = (at: Tile, press: MapPress | null): void => {
        if (sampler === pick) sampler = null;
        const where = press === null ? null : { x: press.clientX, y: press.clientY };
        const name = kindOn(pickedNode({ hx: at.col, hy: at.row }, where), words.tint.noSample);
        if (name !== null) deps.sampled(name);
      };
      const pick: MapPick = {
        purpose: words.tint.sampling,
        mouse: words.mouse.pinsSample,
        drag: null,
        stays: false,
        picked: (at, _size, press) => sample(at, press),
        enter: (at) => sample(at, null),
        cancelled: () => {
          if (sampler === pick) sampler = null;
        },
      };
      // Arming ends the pick armed before, this one's own too, so it is held only once armed.
      map.arm(pick);
      sampler = pick;
    },
    putSamplerAway() {
      if (sampler === null) return;
      sampler = null;
      map.release();
    },
    dispose: () => input.dispose(),
  };
}
