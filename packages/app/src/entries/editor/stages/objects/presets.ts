import {
  type LandscapeKind,
  type ObjectCategory,
  SCATTER_PRESETS,
  type ScatterPreset,
  SHOAL_FISH,
} from '@open-northland/editor/objects';
import { textWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { SearchWords } from './catalogue.js';
import { familyWordOf } from './names.js';
import type { PickerKinds } from './picker.js';

/** A preset as „Rozsiej” lists it. */
export interface PresetEntry {
  readonly preset: ScatterPreset;
  readonly label: string;
  /** What it sows and where it grows. */
  readonly tip: string;
  readonly search: SearchWords;
  /** The labels of its parts, by index, which „Skład” shows. */
  readonly parts: readonly string[];
}

/** The presets, in the catalogue's order: a part of landscape objects named by its own word or its first
 *  graphic's family, a herd by the game's name of its species. */
export function presetEntries(
  words: EditorMessages['objects'],
  speciesLabel: (species: string) => string,
): readonly PresetEntry[] {
  const { scatter } = words;
  return SCATTER_PRESETS.map((preset) => {
    const { label, tip, words: everyday } = scatter.presets[preset.id];
    const { label: categoryLabel, words: categoryWords } = words.categories[preset.category];
    const parts =
      preset.sows === 'landscape'
        ? preset.parts.map((part) => {
            if (part.word !== undefined) return scatter.parts[part.word];
            const first = Object.values(part.kinds)[0]?.[0] ?? '';
            return familyWordOf(first, words.names) ?? first;
          })
        : preset.sows === 'herds'
          ? preset.parts.map((part) => speciesLabel(part.species))
          : [];
    return {
      preset,
      label,
      tip: formatMessage(tip, { fish: SHOAL_FISH.initial }),
      search: {
        name: textWords(label),
        graphic: textWords(everyday),
        category: textWords(`${categoryLabel} ${categoryWords}`),
      },
      parts,
    };
  });
}

/** The categories „Rozsiej” has presets of, in the chips' order. */
const PRESET_CATEGORIES: readonly ObjectCategory[] = ['trees', 'rocks', 'deposits', 'animals', 'fish'];

/** How „Rozsiej” lists its presets: a chip for each category it has presets of, „Budynki i ludzie”
 *  disabled with the way to place them, and each preset's tile with its picture. */
export function presetPickerKinds(
  words: EditorMessages['objects'],
  paint: (preset: ScatterPreset, image: HTMLImageElement) => Promise<boolean>,
): PickerKinds<PresetEntry> {
  return {
    chips: [
      ...PRESET_CATEGORIES.map((id) => ({ id, disabled: null })),
      { id: 'owned', disabled: words.scatter.ownedOff },
    ],
    categoryOf: (entry) => entry.preset.category,
    rarelyPlaced: () => false,
    groups: (entries) => [{ heading: null, entries }],
    look: {
      label: (entry) => entry.label,
      tip: (entry) => `${entry.label}: ${entry.tip}`,
      marks: () => [],
      paint: (entry, image) => paint(entry.preset, image),
    },
  };
}

/** Whether a stroke of `preset` with „Różny wiek” draws growth: one of its plants grows in stages. */
export function presetGrows(preset: ScatterPreset, kinds: ReadonlyMap<string, LandscapeKind>): boolean {
  return (
    preset.sows === 'landscape' &&
    preset.category === 'trees' &&
    preset.parts.some((part) =>
      Object.values(part.kinds).some((names) => names.some((name) => (kinds.get(name)?.highest ?? 1) > 1)),
    )
  );
}
