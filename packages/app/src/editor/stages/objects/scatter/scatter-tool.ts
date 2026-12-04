import type { MapNode } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  beginScatter,
  type FreeNodes,
  type LandscapeKind,
  type ScatterContent,
  type ScatterOptions,
  type ScatterRefusal,
  type ScatterStroke,
  type ScatterWriteRefusal,
  type SkippedBy,
  type Sown,
  scatterEstimate,
  writeScatter,
} from '@open-northland/editor/objects';
import { type GroundTable, MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES } from '@open-northland/map-format';
import type { MapObjectSprite } from '@open-northland/render';
import { Rng } from '@open-northland/sim';
import type { Texture } from 'pixi.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import { createBrushInput } from '../../../brush/brush-input.js';
import { brushOutlineShape, type OutlineShape } from '../../../brush/outline.js';
import { stampSpacing, stampsAlong } from '../../../brush/path.js';
import { ESC_NAME, LARGER_KEY, SMALLER_KEY } from '../../../shell/keys.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import { FISH_TINT, PLAIN_TINT } from '../amounts.js';
import { textureOf } from '../ghost.js';
import type { ObjectsMap } from '../map.js';
import type { SownMark } from '../marks.js';
import type { BrushSource } from './brush.js';

/** What the brush of „Postaw” sows with now. */
export interface Sowing {
  readonly source: BrushSource;
  readonly options: ScatterOptions;
}

export interface ScatterToolDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly grounds: GroundTable;
  /** Every landscape kind of the content by name. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** Which nodes are free for a landscape object, the answer „Postaw” places by too. */
  readonly free: FreeNodes;
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly map: ObjectsMap;
  readonly sowing: () => Sowing;
  /** Whether the stage is open with „Postaw” brushing, and nothing else holds the keys. */
  readonly scatters: () => boolean;
  readonly toast: (text: string) => void;
  /** A new seed for a stroke. */
  readonly seed: () => number;
}

/** The brush of „Postaw” on the map: its outline and what a click sows under the pointer, and the
 *  strokes of the left button. */
export interface ScatterTool {
  /** The node under the pointer, or null off the map. */
  hover(node: Tile | null): void;
  /** The tool, the preset or the options changed, or the stage opened or closed: the outline, the word at
   *  the pointer and the mouse line follow. */
  refresh(): void;
  dispose(): void;
}

/** What a stroke left out, named in this order. */
const SKIPPED_ORDER: readonly SkippedBy[] = ['building', 'unit', 'road'];

/** The words that say why `refusal` sows nothing of `source`. */
export function scatterRefusalText(
  words: EditorMessages['objects'],
  source: BrushSource,
  refusal: ScatterRefusal | ScatterWriteRefusal,
): string {
  const { refusals, scatter } = words;
  const grows = (where: string): string => source.notOn(where);
  if (typeof refusal === 'string') {
    if (refusal === 'unitsFull') return formatMessage(refusals.unitsFull, { most: MAX_LONG_LIST_ENTRIES });
    return refusal === 'noFreeId' ? refusals.noFreeId : refusals.noFreeKind;
  }
  switch (refusal.reason) {
    case 'ground':
      return grows(scatter.where[refusal.ground ?? 'other']);
    case 'steep':
    case 'water':
      return grows(scatter.where[refusal.reason]);
    case 'land':
      return refusals.fishOnWater;
    case 'taken':
      return refusals.taken;
    case 'outsideMap':
      return refusals.outsideMap;
    case 'shoalsFull':
      return formatMessage(refusals.shoalsFull, { most: MAX_FISH_SWARMS });
    case 'noWay':
      return refusals.noWay;
  }
}

/**
 * The brush of „Postaw”: under the pointer its outline with what one click sows about, or
 * why it sows nothing; a drag sows under the brush, its things shown as ghosts with their count at the
 * pointer, and the release writes them as one undo step. Esc and the right button take the stroke back
 * and sow nothing. Each stroke draws from a seed of its own.
 */
export function createScatterTool(deps: ScatterToolDeps): ScatterTool {
  const { model, scope, map } = deps;
  const words = deps.words.objects;
  const { scatter } = words;
  const tag = bcp47Tag();
  const content: ScatterContent = {
    grounds: deps.grounds,
    kinds: deps.kinds,
    free: deps.free,
    stands: map.walkable,
  };
  let hovered: MapNode | null = null;
  let stroke: { readonly sowing: Sowing; readonly scatter: ScatterStroke; ghosts: number } | null = null;
  /** Whether the outline and the word at the pointer are shown, so a tool put away hides them once. */
  let shown = false;
  let ghosted = false;
  /** The estimate last read, by what it read: the node, the preset, the options and the map's edit. */
  let estimated: { readonly key: string; readonly text: string; readonly refused: boolean } | null = null;
  /** The ghosts' pictures by kind and level, each read once from the map's loader. */
  const pictures = new Map<string, SownMark['picture'] | 'loading'>();

  const shapeOf = (size: number): OutlineShape => brushOutlineShape({ size, shape: 'circle' });
  const sizeKeys: ToolHint = {
    inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }],
    does: words.mouse.brushSize,
  };
  const cancelKeys: ToolHint = {
    inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_NAME }],
    does: words.mouse.cancelsStroke,
  };
  // Esc and the right button cancel a stroke while one lasts; Esc else puts the tool down, which the
  // shell says.
  const keys = (): readonly ToolHint[] => (stroke === null ? [sizeKeys] : [sizeKeys, cancelKeys]);
  /** How many things `count` is, in the source's words. */
  const counted = (source: BrushSource, count: number): string => source.counted(count, tag);
  /** What a click at `at` sows about, or why it sows nothing, read again only when something it reads
   *  changed. */
  const estimate = (at: MapNode, sowing: Sowing): { readonly text: string; readonly refused: boolean } => {
    const { source, options } = sowing;
    const key = `${at.hx},${at.hy}|${source.key}|${options.size}|${options.density}|${options.onlyWhereItGrows}|${options.replace}|${[...options.parts].join(',')}|${model.generation}`;
    if (estimated?.key === key) return estimated;
    const { count, refusal } = scatterEstimate(scope, content, source.sowing, options, at);
    estimated =
      refusal === null
        ? { key, text: formatMessage(scatter.estimate, { things: counted(source, count) }), refused: false }
        : { key, text: scatterRefusalText(words, source, refusal), refused: true };
    return estimated;
  };
  /** The ghost of a sown thing. */
  const markOf = (thing: Sown): SownMark => ({
    hx: thing.hx,
    hy: thing.hy,
    picture: thing.thing === 'landscape' ? pictureOf(thing.kind.name, thing.level) : null,
    tint: thing.thing === 'shoal' ? FISH_TINT : PLAIN_TINT,
    refused: false,
  });
  /** The ghosts of what the stroke sowed since they were last drawn: a stamp draws what it added. */
  const showSown = (): void => {
    if (stroke === null) return;
    const { sown } = stroke.scatter;
    map.marks.sown(sown.slice(stroke.ghosts).map(markOf));
    stroke.ghosts = sown.length;
  };
  /** The ghost picture of `name` at `level`; null until the map's loader gives it, then the ghosts are
   *  drawn again. */
  const pictureOf = (name: string, level: number): SownMark['picture'] => {
    const key = `${name}:${level}`;
    const known = pictures.get(key);
    if (known !== undefined) return known === 'loading' ? null : known;
    pictures.set(key, 'loading');
    void deps.sprite(name, level).then((sprite) => {
      const texture: Texture | null = textureOf(sprite);
      const frame = sprite?.frames[0];
      const scale = sprite?.scale ?? 1;
      pictures.set(
        key,
        texture === null || frame === undefined
          ? null
          : { texture, offsetX: frame.offsetX * scale, offsetY: frame.offsetY * scale, scale },
      );
      // A picture that came after its ghosts were drawn: the stroke's ghosts are drawn again with it.
      if (stroke !== null) map.marks.sowing(stroke.scatter.sown.map(markOf));
    });
    return null;
  };

  const refresh = (): void => {
    const scatters = deps.scatters();
    if (!scatters) input.end();
    const sowing = deps.sowing();
    const at = hovered;
    const said =
      !scatters || at === null
        ? null
        : stroke === null
          ? estimate(at, sowing)
          : { text: counted(sowing.source, stroke.scatter.count), refused: false };
    const show = scatters && !map.armed() && at !== null;
    if (show || shown) map.outline(show ? at : null, shapeOf(sowing.options.size), said?.refused === true);
    shown = show;
    if (!scatters) {
      // The ghost is the tool chosen now's.
      if (ghosted) map.ghost(null);
      ghosted = false;
      return;
    }
    ghosted = true;
    const preset = sowing.source.label;
    if (at === null || said === null) {
      map.ghost(null);
      map.setMouse({
        left: formatMessage(words.mouse.scatters, { preset }),
        right: words.mouse.putsDownOrErases,
        keys: keys(),
      });
      return;
    }
    map.ghost({
      sprite: null,
      hx: at.hx,
      hy: at.hy,
      others: [],
      ring: null,
      amount: null,
      refusal: said.refused ? said.text : null,
      note: said.refused ? null : said.text,
    });
    map.setMouse({
      left: said.refused
        ? formatMessage(words.mouse.scatterRefused, { reason: said.text })
        : formatMessage(words.mouse.scatters, { preset }),
      right: words.mouse.putsDownOrErases,
      keys: keys(),
    });
  };
  /** What a stroke left out where units, buildings or the road stand, in words; null for nothing. */
  const skippedText = (source: BrushSource, skipped: ReadonlyMap<SkippedBy, number>): string | null => {
    const total = [...skipped.values()].reduce((sum, count) => sum + count, 0);
    if (total === 0) return null;
    const reasons = SKIPPED_ORDER.filter((by) => (skipped.get(by) ?? 0) > 0).map(
      (by) => scatter.skippedBy[by],
    );
    return formatMessage(scatter.skipped, {
      things: counted(source, total),
      reasons: reasons.join(deps.words.shell.listJoiner),
    });
  };
  /** Write what a stroke sowed; whether it wrote, else it says why not. */
  const write = (sowing: Sowing, sown: readonly Sown[], count: number): boolean => {
    const { source } = sowing;
    const name = { key: 'objects.steps.scatter', params: { preset: source.label, count } };
    const refused = writeScatter(model, deps.history, scope.subMap, sown, { name, stage: 'objects' });
    if (refused !== null)
      deps.toast(formatMessage(scatter.nothing, { reason: scatterRefusalText(words, source, refused) }));
    return refused === null;
  };
  const input = createBrushInput({
    canvas: map.canvas,
    // The brush stamps on the nodes of the lattice, as the objects stand on them.
    vertexAt(clientX, clientY) {
      const node = map.nodeAt(clientX, clientY);
      return node === null ? null : { column: node.col, row: node.row };
    },
    spaceGrabs: () => map.spaceGrabs(),
    // The right button is „Gumka”'s under „Postaw” (erase/erase-tool.ts).
    paints: (button) => button === 'main' && deps.scatters() && !map.armed(),
    // Alt + click is the stage's: it takes the kind under the pointer for „Postaw”.
    pick: () => {},
    begin() {
      const sowing = deps.sowing();
      const rng = new Rng(deps.seed());
      const open = beginScatter(scope, content, sowing.source.sowing, sowing.options, () => rng.next());
      stroke = { sowing, scatter: open, ghosts: 0 };
      // The brush's stamp spacing counted in nodes, half the way it counts in vertices, so a drag of a
      // narrow brush misses no node.
      const spacing = stampSpacing(sowing.options.size);
      const close = (): void => {
        stroke = null;
        map.marks.sowing(null);
      };
      return {
        stroke: {
          end() {
            const sown = open.end();
            const count = open.count;
            close();
            if (sown.length === 0) {
              const refusal = open.refusal();
              if (refusal !== null)
                deps.toast(
                  formatMessage(scatter.nothing, {
                    reason: scatterRefusalText(words, sowing.source, refusal),
                  }),
                );
              return;
            }
            if (!write(sowing, sown, count)) return;
            const replaced = open.replaced === 0 ? null : countText(scatter.replaced, open.replaced, tag);
            const told = [replaced, skippedText(sowing.source, open.skipped)].flatMap((text) =>
              text === null ? [] : [text],
            );
            if (told.length > 0) deps.toast(joinSentences(deps.words.shell, told));
          },
          cancel: close,
        },
        stamp(at) {
          open.stamp({ hx: at.column, hy: at.row });
          showSown();
          refresh();
        },
        along: (from, to) => stampsAlong(from, to, spacing),
        reachesPointer: true,
        repeatMs: null,
      };
    },
    stroking(state) {
      if (state === 'cancelled') deps.toast(scatter.cancelled);
      refresh();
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
    dispose() {
      input.dispose();
      if (stroke !== null) map.marks.sowing(null);
      for (const picture of pictures.values())
        if (picture !== null && picture !== 'loading') picture.texture.destroy(true);
    },
  };
}
