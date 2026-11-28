import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type LatticeNode,
  type ScatterContent,
  type ScatterOptions,
  type ScatterRefusal,
  sownKindsAt,
} from '@open-northland/editor/objects';
import type { CatalogueEntry, HerdEntry, LandscapeEntry, ShoalEntry } from './catalogue.js';
import { familyOf } from './names.js';
import type { PresetEntry } from './presets.js';

/**
 * The kinds of `entry`'s family the catalogue lists, in its order, as the pictures of one thing: „Buk 1”,
 * „Buk 2”, „Buk 3” of `beech 01` to `beech 03`; the rarely placed ones only beside a rarely placed entry.
 * Any other entry is its own one variant.
 */
export function familyVariants(
  catalogue: readonly CatalogueEntry[],
  entry: CatalogueEntry,
): readonly CatalogueEntry[] {
  if (entry.thing !== 'landscape') return [entry];
  const family = familyOf(entry.kind.name);
  const members = catalogue.filter(
    (other): other is LandscapeEntry =>
      other.thing === 'landscape' &&
      familyOf(other.kind.name) === family &&
      (entry.rarelyPlaced || !other.rarelyPlaced),
  );
  return members.includes(entry) ? members : [entry];
}

/** What a preset's variants are read from: the map and the content a stroke reads, and the catalogue's
 *  kinds a variant shows as. */
export interface PresetVariantsDeps {
  readonly scope: MapScopeModel;
  readonly content: ScatterContent;
  readonly byName: ReadonlyMap<string, LandscapeEntry>;
  readonly herds: ReadonlyMap<string, HerdEntry>;
  readonly shoal: ShoalEntry | undefined;
}

/**
 * The kinds one click of `entry` in single placing may put on node `at`, as the catalogue lists them, in
 * the preset's order: a landscape preset's kinds of the parts left on that grow on the ground there, an
 * animal preset's species, the shoal; or why the node takes none of a landscape preset. Off the map, the
 * kinds of its first part on the part's first ground, which the ghost shows meanwhile.
 */
export function presetVariantsAt(
  deps: PresetVariantsDeps,
  entry: PresetEntry,
  options: ScatterOptions,
  at: LatticeNode | null,
): readonly CatalogueEntry[] | ScatterRefusal {
  const { preset } = entry;
  const partsOn = <Part>(parts: readonly Part[]): Part[] =>
    parts.filter((_, part) => options.parts.has(part));
  switch (preset.sows) {
    case 'shoals':
      return deps.shoal === undefined ? [] : [deps.shoal];
    case 'herds':
      return partsOn(preset.parts).flatMap((part) => deps.herds.get(part.species) ?? []);
    case 'landscape': {
      const listed = (names: readonly string[]): LandscapeEntry[] =>
        names.flatMap((name) => deps.byName.get(name) ?? []);
      if (at === null) return listed(Object.values(partsOn(preset.parts)[0]?.kinds ?? {})[0] ?? []);
      const kinds = sownKindsAt(deps.scope, deps.content, preset, options, at);
      return 'reason' in kinds ? kinds : listed(kinds.map((kind) => kind.name));
    }
  }
}
