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
import type { ObjectsMap } from './map.js';
import { createPicker } from './picker.js';
import { createPresetArt } from './preset-art.js';
import { type PresetEntry, presetEntries, presetGrows, presetPickerKinds } from './presets.js';
import { createScatterOptions } from './scatter-options.js';
import { createScatterTool } from './scatter-tool.js';
import type { ObjectsContent } from './stage.js';

/** „Rozmiar pędzla” of „Rozsiej” as the stage opens (UI.md "Tools"). An editor design value. */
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
  /** Whether the stage is open with „Rozsiej” chosen, and nothing else holds the keys. */
  readonly scatters: () => boolean;
  /** The author chose a preset or changed an option: the stage shows its choices again, with „Rozsiej”
   *  taken up. */
  readonly chose: () => void;
}

/** „Rozsiej” in the Obiekty stage: its catalogue of presets, its options and the tool on the map. */
export interface ScatterBlock {
  readonly picker: HTMLElement;
  readonly options: HTMLElement;
  /** Show the block as the author's choices stand, or hide it while another tool is chosen. */
  show(shown: boolean): void;
  /** Widen the brush by `step` cells, within its range. */
  resize(step: number): void;
  /** Whether the chosen preset sows shoals. */
  sowsShoals(): boolean;
  hover(node: Tile | null): void;
  /** The tool lets go of the map or takes it up again as the stage closes or opens. */
  refresh(): void;
  dispose(): void;
}

/**
 * „Rozsiej” (UI.md "Catalogue", "Options"): the presets under their chips with their pictures, the brush,
 * the density, the two switches and „Skład”, all kept for the session, and the strokes on the map.
 */
export function createScatterBlock(deps: ScatterBlockDeps): ScatterBlock {
  const { words, content, kinds } = deps;
  const objects = words.objects;
  const presets = presetEntries(objects, content.speciesLabel);
  const [first] = presets;
  // The presets are the editor's own data, never empty.
  if (first === undefined) throw new Error('objects stage: no scatter presets');
  let preset = first;
  let sowing: Omit<ScatterOptions, 'parts'> = {
    size: SCATTER_SIZE,
    density: DENSITY.initial,
    onlyWhereItGrows: true,
    mixedAges: false,
  };
  /** The parts „Skład” keeps on, by preset; every part until the author turns one off. */
  const partsOn = new Map<PresetEntry, ReadonlySet<number>>();
  const partsOf = (entry: PresetEntry): ReadonlySet<number> =>
    partsOn.get(entry) ?? new Set(entry.parts.length === 0 ? [0] : entry.parts.keys());
  const options = (): ScatterOptions => ({ ...sowing, parts: partsOf(preset) });

  const picker = createPicker({
    words: objects,
    catalogue: presets,
    kinds: presetPickerKinds(
      objects,
      createPresetArt({
        sprite: content.sprite,
        kinds,
        animal: content.animalPicture,
        fish: content.fishPicture,
      }),
    ),
    label: objects.scatter.catalogue,
    onChoose(entry, remembered) {
      if (remembered) picker.remember(entry);
      preset = entry;
      deps.chose();
    },
  });
  const panel = createScatterOptions(objects, (next) => {
    const { parts, ...rest } = next;
    if (parts !== undefined) partsOn.set(preset, parts);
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
    sowing: () => ({ entry: preset, options: options() }),
    scatters: deps.scatters,
    toast: deps.toast,
    seed: () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
  });
  return {
    picker: picker.element,
    options: panel.element,
    show(shown) {
      picker.element.hidden = !shown;
      panel.element.hidden = !shown;
      picker.show(preset, shown);
      panel.show(preset, options(), presetGrows(preset.preset, kinds));
      tool.refresh();
    },
    resize(step) {
      sowing = { ...sowing, size: Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, sowing.size + step)) };
    },
    sowsShoals: () => preset.preset.sows === 'shoals',
    hover: (node) => tool.hover(node),
    refresh: () => tool.refresh(),
    dispose() {
      tool.dispose();
      picker.dispose();
    },
  };
}
