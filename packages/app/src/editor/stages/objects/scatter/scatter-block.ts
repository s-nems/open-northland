import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  DENSITY,
  type FreeNodes,
  type LandscapeKind,
  type ObjectSection,
  type ScatterOptions,
} from '@open-northland/editor/objects';
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { ObjectsMap } from '../map.js';
import type { ObjectsContent } from '../stage.js';
import type { BrushSource } from './brush.js';
import { createScatterOptions, type ScatterOptionsPanel } from './scatter-options.js';
import { createScatterTool } from './scatter-tool.js';

/** „Rozmiar pędzla” of „Postaw” brushing as the stage opens: sowing is sparse, so a brush wide enough for
 *  a grove. An editor design value. */
const SCATTER_SIZE = 7;
/** The sections whose „Tylko tam, gdzie to rośnie” starts on: none by default, so a stroke sows
 *  wherever it passes unless the author switches habitat filtering on. An editor design value. */
const ONLY_WHERE_IT_GROWS: ReadonlySet<ObjectSection> = new Set();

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
  /** „Zastępuj” as it stands for the brush. */
  readonly replaces: () => boolean;
  /** The author changed an option: the stage shows its choices again. */
  readonly chose: () => void;
}

/** The brush of „Postaw” in the Obiekty stage: its options and the tool on the map. */
export interface ScatterBlock {
  /** The brush's own rows, each for the stage to lay in its group. */
  readonly parts: Pick<ScatterOptionsPanel, 'density' | 'mix' | 'mixedAges' | 'onlyWhere'>;
  /** Show the options as the author's choices stand, or hide them while the brush is not chosen. */
  show(shown: boolean): void;
  /** The brush's size. */
  size(): number;
  /** Take `size` for the brush. */
  resizeTo(size: number): void;
  /** Whether the brush sows shoals. */
  sowsShoals(): boolean;
  /** The options a stroke of `source` sows with. */
  optionsOf(source: BrushSource): ScatterOptions;
  /** The options single placing of a set reads: every part, anywhere it fits (never blocked by habitat),
   *  full grown, and „Zastępuj” as `replace` says. */
  placingOptionsOf(source: BrushSource, replace: boolean): ScatterOptions;
  hover(node: Tile | null): void;
  /** The tool lets go of the map or takes it up again as the stage closes or opens. */
  refresh(): void;
  dispose(): void;
}

/**
 * The brush of „Postaw”: the brush, the density, the switches, „Tylko tam, gdzie to rośnie” for each
 * section, and „Skład”, all kept for the session, and the strokes on the map.
 */
export function createScatterBlock(deps: ScatterBlockDeps): ScatterBlock {
  const { words, content, kinds } = deps;
  let sowing: Omit<ScatterOptions, 'parts' | 'onlyWhereItGrows' | 'replace'> = {
    size: SCATTER_SIZE,
    density: DENSITY.initial,
    mixedAges: false,
  };
  /** „Tylko tam, gdzie to rośnie” as the author set it for each section. */
  const onlyWhere = new Map<ObjectSection, boolean>();
  const onlyWhereOf = (source: BrushSource): boolean =>
    onlyWhere.get(source.sowing.section) ?? ONLY_WHERE_IT_GROWS.has(source.sowing.section);
  /** The parts „Skład” keeps on, by source; every part until the author turns one off. */
  const partsOn = new Map<string, ReadonlySet<number>>();
  const partsOf = (source: BrushSource): ReadonlySet<number> => partsOn.get(source.key) ?? allParts(source);
  // „Tylko tam, gdzie to rośnie” holds only where the editor knows where a kind grows, „Różny wiek” only
  // where a plant grows in stages.
  const options = (source: BrushSource): ScatterOptions => ({
    ...sowing,
    replace: deps.replaces(),
    mixedAges: source.grows && sowing.mixedAges,
    onlyWhereItGrows: source.habitat && onlyWhereOf(source),
    parts: partsOf(source),
  });
  const allParts = (source: BrushSource): ReadonlySet<number> =>
    new Set(source.parts.length === 0 ? [0] : source.parts.keys());

  const panel = createScatterOptions(words.objects, (next) => {
    const { parts, onlyWhereItGrows, ...rest } = next;
    const source = deps.source();
    if (parts !== undefined) partsOn.set(source.key, parts);
    if (onlyWhereItGrows !== undefined) onlyWhere.set(source.sowing.section, onlyWhereItGrows);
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
    parts: panel,
    show(shown) {
      const source = deps.source();
      panel.show(shown ? source : null, {
        ...sowing,
        replace: deps.replaces(),
        onlyWhereItGrows: onlyWhereOf(source),
        parts: partsOf(source),
      });
      tool.refresh();
    },
    size: () => sowing.size,
    resizeTo(size) {
      sowing = { ...sowing, size };
    },
    sowsShoals: () => deps.source().sowing.sows === 'shoals',
    optionsOf: options,
    placingOptionsOf: (source, replace) => ({
      ...sowing,
      onlyWhereItGrows: false,
      mixedAges: false,
      parts: allParts(source),
      replace,
    }),
    hover: (node) => tool.hover(node),
    refresh: () => tool.refresh(),
    dispose: () => tool.dispose(),
  };
}
