import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  DENSITY,
  type FreeNodes,
  type LandscapeKind,
  type ScatterOptions,
} from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { BrushSource } from './brush.js';
import type { ObjectsMap } from './map.js';
import { createScatterOptions } from './scatter-options.js';
import { createScatterTool } from './scatter-tool.js';
import type { ObjectsContent } from './stage.js';

/** „Rozmiar pędzla” of „Postaw” brushing as the stage opens (UI.md "Tools"). An editor design value. */
const SCATTER_SIZE = 7;

export interface ScatterBlockDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly content: ObjectsContent;
  /** Every landscape kind of the content by name. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** Which nodes are free for a landscape object. */
  readonly free: FreeNodes;
  readonly map: ObjectsMap;
  readonly toast: (text: string) => void;
  /** What the brush sows now. */
  readonly source: () => BrushSource;
  /** Whether the stage is open with „Postaw” brushing, and nothing else holds the keys. */
  readonly scatters: () => boolean;
  /** The author changed an option: the stage shows its choices again. */
  readonly chose: () => void;
}

/** The brush of „Postaw” in the Obiekty stage: its options and the tool on the map. */
export interface ScatterBlock {
  readonly options: HTMLElement;
  /** Show the options as the author's choices stand, or hide them while the brush is not chosen. */
  show(shown: boolean): void;
  /** Widen the brush by `step` cells, within its range. */
  resize(step: number): void;
  /** Whether the brush sows shoals. */
  sowsShoals(): boolean;
  /** The options a stroke of `source` sows with. */
  optionsOf(source: BrushSource): ScatterOptions;
  /** The options single placing of a preset's variants reads: every part, only where it grows, whatever
   *  „Skład” and the brush's switches, hidden then, say. */
  placingOptionsOf(source: BrushSource): ScatterOptions;
  hover(node: Tile | null): void;
  /** The tool lets go of the map or takes it up again as the stage closes or opens. */
  refresh(): void;
  dispose(): void;
}

/**
 * The brush of „Postaw” (UI.md "Options"): the brush, the density, the two switches and „Skład”, all kept
 * for the session, and the strokes on the map.
 */
export function createScatterBlock(deps: ScatterBlockDeps): ScatterBlock {
  const { words, content, kinds } = deps;
  let sowing: Omit<ScatterOptions, 'parts'> = {
    size: SCATTER_SIZE,
    density: DENSITY.initial,
    onlyWhereItGrows: true,
    mixedAges: false,
  };
  /** The parts „Skład” keeps on, by source; every part until the author turns one off. */
  const partsOn = new Map<string, ReadonlySet<number>>();
  const partsOf = (source: BrushSource): ReadonlySet<number> => partsOn.get(source.key) ?? allParts(source);
  // „Tylko tam, gdzie to rośnie” holds only where the editor knows where a kind grows.
  const options = (source: BrushSource): ScatterOptions => ({
    ...sowing,
    onlyWhereItGrows: source.habitat && sowing.onlyWhereItGrows,
    parts: partsOf(source),
  });
  const allParts = (source: BrushSource): ReadonlySet<number> =>
    new Set(source.parts.length === 0 ? [0] : source.parts.keys());

  const panel = createScatterOptions(words.objects, (next) => {
    const { parts, ...rest } = next;
    if (parts !== undefined) partsOn.set(deps.source().key, parts);
    sowing = { ...sowing, ...rest };
    deps.chose();
  });
  const tool = createScatterTool({
    words,
    model: deps.model,
    scope: deps.scope,
    history: deps.history,
    grounds: content.grounds,
    kinds,
    free: deps.free,
    sprite: content.sprite,
    map: deps.map,
    sowing: () => {
      const source = deps.source();
      return { source, options: options(source) };
    },
    scatters: deps.scatters,
    toast: deps.toast,
    seed: () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
  });
  return {
    options: panel.element,
    show(shown) {
      panel.element.hidden = !shown;
      const source = deps.source();
      panel.show(source, { ...sowing, parts: partsOf(source) });
      tool.refresh();
    },
    resize(step) {
      sowing = { ...sowing, size: Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, sowing.size + step)) };
    },
    sowsShoals: () => deps.source().sowing.sows === 'shoals',
    optionsOf: options,
    placingOptionsOf: (source) => ({
      ...sowing,
      onlyWhereItGrows: source.habitat,
      mixedAges: false,
      parts: allParts(source),
    }),
    hover: (node) => tool.hover(node),
    refresh: () => tool.refresh(),
    dispose: () => tool.dispose(),
  };
}
