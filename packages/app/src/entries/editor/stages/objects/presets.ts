import {
  type LandscapeKind,
  SCATTER_PRESETS,
  type ScatterPreset,
  SHOAL_FISH,
  type Sowing,
} from '@open-northland/editor/objects';
import { textWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { SearchWords } from './catalogue-entries.js';
import { familyWordOf } from './names.js';

/** A preset as „Postaw” lists it among its mixes. */
export interface PresetEntry {
  readonly thing: 'preset';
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
      thing: 'preset',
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

/** Whether a stroke of `sowing` with „Różny wiek” draws growth: one of its plants grows in stages. */
export function presetGrows(sowing: Sowing, kinds: ReadonlyMap<string, LandscapeKind>): boolean {
  return (
    sowing.sows === 'landscape' &&
    sowing.parts.some((part) =>
      Object.values(part.kinds).some((names) =>
        names.some((name) => kinds.get(name)?.grows === true && (kinds.get(name)?.highest ?? 1) > 1),
      ),
    )
  );
}
