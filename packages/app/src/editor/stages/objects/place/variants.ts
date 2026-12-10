import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  familyOf,
  groupItemAt,
  type ScatterContent,
  type ScatterOptions,
  type ScatterRefusal,
  sownKindsAt,
} from '@open-northland/editor/objects';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import {
  type CatalogueEntry,
  type HerdEntry,
  type LandscapeEntry,
  rarelyPlaced,
  type ShoalEntry,
} from '../catalogue/entries.js';
import type { GroupEntry } from '../catalogue/groups.js';
import type { PresetEntry } from '../catalogue/presets.js';
import type { KindSettings } from '../options/kind-settings.js';
import type { PlaceChoice } from '../picker/kind-picker.js';
import type { BrushSource } from '../scatter/brush.js';
import { scatterRefusalText } from '../scatter/scatter-tool.js';
import { VARIANT_KEY } from '../tools/keys.js';
import type { Placing } from './place-tool.js';

/**
 * The kinds of `entry`'s family the catalogue lists, in its order, as the pictures of one thing: „Buk 1”,
 * „Buk 2”, „Buk 3” of `beech 01` to `beech 03`; the rarely placed ones only beside a rarely placed entry.
 * Any other entry is its own one variant.
 */
function familyVariants(
  catalogue: readonly CatalogueEntry[],
  entry: CatalogueEntry,
): readonly CatalogueEntry[] {
  if (entry.thing !== 'landscape') return [entry];
  const family = familyOf(entry.kind.name);
  const members = catalogue.filter(
    (other): other is LandscapeEntry =>
      other.thing === 'landscape' &&
      familyOf(other.kind.name) === family &&
      (rarelyPlaced(entry) || !rarelyPlaced(other)),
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
function presetVariantsAt(
  deps: PresetVariantsDeps,
  entry: PresetEntry,
  options: ScatterOptions,
  at: MapNode | null,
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

const SHIFT_KEY = 'Shift';
/** The node a group's draw off the map is read at, which the ghost shows until the pointer finds the map. */
const OFF_MAP: MapNode = { hx: 0, hy: 0 };
/** How many draws R tries for another item of a group than the one shown, so a group whose one item
 *  weighs nearly all still steps on. */
const OTHER_DRAW_TRIES = 256;

export interface VariantStepperDeps {
  readonly words: EditorMessages['objects'];
  /** The kinds „Postaw” places, whose families a kind steps through. */
  readonly placeable: readonly CatalogueEntry[];
  /** The kind a preset shows where none of its variants is known. */
  readonly first: CatalogueEntry;
  /** What a preset's variants are read from. */
  readonly presets: PresetVariantsDeps;
  /** What „Postaw” places. */
  readonly chosen: () => PlaceChoice;
  /** The options single placing of a preset's variants reads. */
  readonly options: () => ScatterOptions;
  /** The brush of the choice, whose words say why a node takes none of a preset's variants. */
  readonly brush: () => BrushSource;
  readonly placedLevelOf: KindSettings['placedLevelOf'];
  /** Whether „Postaw” is chosen and places singly. */
  readonly single: () => boolean;
  readonly toast: (text: string) => void;
  /** A preset's variant or a group's draw stepped: the ghost follows. */
  readonly stepped: () => void;
  /** A kind's next picture `next` was stepped to, which the catalogue shows chosen. */
  readonly stepTo: (next: CatalogueEntry) => void;
  /** Where a group's draws start, another for every stage opened. */
  readonly seed: number;
}

/** The variants single placing shows and steps through: a preset's kinds that grow on the pointer's node,
 *  the pictures of the chosen kind's family, or a group's draws. */
export interface VariantStepper {
  /** The line under the options that names the variant shown and the key that steps it. */
  readonly element: HTMLElement;
  /** What a click of the preset or the group chosen puts on node `at`, off the map with null. */
  placingAt(at: Tile | null): Placing;
  /** R steps to the next variant, Shift + R to the one before: a preset's next kind shown, a kind's next
   *  picture, which the catalogue shows chosen, a group's next draw. */
  step(by: 1 | -1): void;
  /** The map's objects changed: a group draws its next item, so a click after a click places another. */
  drawAgain(): void;
  /** Show the line as the choice stands. */
  show(): void;
  /** The keys the mouse line names for stepping, none while there is one variant. */
  keys(): readonly ToolHint[];
  /** Another choice: its first variant shows. */
  reset(): void;
}

export function createVariantStepper(deps: VariantStepperDeps): VariantStepper {
  const { words } = deps;
  const variantLine = element('p', 'editor-note editor-objects__variant');
  variantLine.setAttribute('aria-live', 'polite');
  /** Which of a preset's variants single placing shows, counted round the ones a node offers. */
  let variant = 0;
  /** How many draws of a group R and the map's changes stepped past, from `deps.seed`. */
  let draw = 0;
  /** The kind a group's draw shows at the pointer and its level, null before the ghost asked. */
  let drawnShown: LandscapeEntry | null = null;
  let drawnLevel = 0;
  /** The node a group's draw was last shown at. */
  let drawnAt: MapNode = OFF_MAP;
  /** What a click of `group` puts on node `at`: the item its draw picks there, at the item's level. */
  const groupPlacing = (group: GroupEntry, at: MapNode): Placing => {
    const item = groupItemAt(group.group, deps.seed + draw, at);
    const entry = item === undefined ? undefined : deps.presets.byName.get(item.kind.name);
    const placed =
      item === undefined || entry === undefined
        ? { entry: group.face, level: deps.placedLevelOf(group.face) }
        : { entry, level: item.level };
    return { ...placed, owner: null, refusal: null, drawnFrom: group.label };
  };
  /** The family of the kind last asked for, read again only for another kind: the mouse line asks at
   *  every node the pointer crosses. */
  let familyRead: { readonly of: CatalogueEntry; readonly kinds: readonly CatalogueEntry[] } | null = null;
  const familyKinds = (entry: CatalogueEntry): readonly CatalogueEntry[] => {
    if (familyRead?.of !== entry) familyRead = { of: entry, kinds: familyVariants(deps.placeable, entry) };
    return familyRead.kinds;
  };
  /** The kinds single placing steps through on node `at`: a preset's that grow there, else the family of
   *  the kind chosen; or why the preset takes none there. */
  const variantsAt = (at: Tile | null): readonly CatalogueEntry[] | ScatterRefusal => {
    const chosen = deps.chosen();
    if (chosen.thing === 'group') return [];
    if (chosen.thing !== 'preset') return familyKinds(chosen);
    return presetVariantsAt(
      deps.presets,
      chosen,
      deps.options(),
      at === null ? null : { hx: at.col, hy: at.row },
    );
  };
  /** A preset's variants as the pointer's node last offered them, which a node something stands on keeps
   *  showing, and the one shown. */
  let shownVariants: readonly CatalogueEntry[] = [];
  let shownVariant: CatalogueEntry | null = null;
  /** Whether the pointer's node offers the preset's variants; one that offers none shows no variant. */
  let offeredHere = true;
  /** A preset's variants off the map, which the ghost shows until the pointer finds the map. */
  const variantsOffMap = (): readonly CatalogueEntry[] => {
    const found = variantsAt(null);
    return 'reason' in found ? [] : found;
  };
  /** How many variants R steps through now. */
  const variantCount = (): number => {
    const chosen = deps.chosen();
    if (chosen.thing === 'group') return chosen.group.items.length;
    if (chosen.thing === 'preset') return shownVariants.length;
    const found = variantsAt(null);
    return 'reason' in found ? 1 : found.length;
  };
  const show = (): void => {
    const chosen = deps.chosen();
    if (chosen.thing === 'group') {
      setHidden(variantLine, !deps.single() || drawnShown === null);
      if (drawnShown === null) return;
      const { name } = drawnShown.kind;
      // The level, where the group draws the kind at more than one.
      const levels = new Set(
        chosen.group.items.flatMap((item) => (item.kind.name === name ? [item.level] : [])),
      );
      write(
        variantLine,
        levels.size > 1
          ? formatMessage(words.variant.groupLevel, {
              kind: drawnShown.label,
              level: drawnLevel,
              key: VARIANT_KEY,
            })
          : formatMessage(words.variant.group, { kind: drawnShown.label, key: VARIANT_KEY }),
      );
      return;
    }
    const count = variantCount();
    const shown = chosen.thing === 'preset' ? shownVariant : chosen;
    const offered = chosen.thing !== 'preset' || offeredHere;
    const showing = deps.single() && offered && count > 1 && shown !== null;
    setHidden(variantLine, !showing);
    if (!showing || shown === null) return;
    const family = chosen.thing === 'preset' ? shownVariants : familyKinds(chosen);
    write(
      variantLine,
      formatMessage(words.variant.line, {
        at: family.indexOf(shown) + 1,
        count,
        kind: shown.label,
        key: VARIANT_KEY,
      }),
    );
  };
  /** The draw `by` steps on from the one shown that puts another item of `group` where it was shown, so R
   *  never shows the same again. */
  const otherDraw = (group: GroupEntry, by: 1 | -1): number => {
    const shown = groupItemAt(group.group, deps.seed + draw, drawnAt);
    for (let tries = 1; tries <= OTHER_DRAW_TRIES; tries++) {
      const item = groupItemAt(group.group, deps.seed + draw + by * tries, drawnAt);
      if (item?.kind.name !== shown?.kind.name || item?.level !== shown?.level) return draw + by * tries;
    }
    return draw + by;
  };
  return {
    element: variantLine,
    placingAt(at) {
      const chosen = deps.chosen();
      if (chosen.thing === 'group') {
        drawnAt = at === null ? OFF_MAP : { hx: at.col, hy: at.row };
        const placing = groupPlacing(chosen, drawnAt);
        if (
          (placing.entry !== drawnShown || placing.level !== drawnLevel) &&
          placing.entry.thing === 'landscape'
        ) {
          drawnShown = placing.entry;
          drawnLevel = placing.level;
          show();
        }
        return placing;
      }
      const found = variantsAt(at);
      const before = shownVariants;
      const offered = !('reason' in found);
      let refusal: string | null = null;
      if (offered) shownVariants = found;
      // A node something stands on keeps the variants shown before, whose kind says what stands there.
      else if (found.reason !== 'taken') refusal = scatterRefusalText(words, deps.brush(), found);
      if (shownVariants.length === 0) shownVariants = variantsOffMap();
      const entry = shownVariants[mod(variant, shownVariants.length)] ?? deps.first;
      const listed =
        before.length === shownVariants.length && before.every((kind, at) => kind === shownVariants[at]);
      if (entry !== shownVariant || !listed || offered !== offeredHere) {
        shownVariant = entry;
        offeredHere = offered;
        show();
      }
      return { entry, level: deps.placedLevelOf(entry), owner: null, refusal };
    },
    step(by) {
      if (variantCount() < 2) {
        deps.toast(words.variant.one);
        return;
      }
      const chosen = deps.chosen();
      if (chosen.thing === 'preset' || chosen.thing === 'group') {
        if (chosen.thing === 'preset') variant += by;
        else draw = otherDraw(chosen, by);
        deps.stepped();
        return;
      }
      const family = familyKinds(chosen);
      const next = family[mod(family.indexOf(chosen) + by, family.length)];
      if (next === undefined) return;
      deps.stepTo(next);
    },
    drawAgain() {
      draw++;
      if (deps.chosen().thing === 'group') deps.stepped();
    },
    show,
    keys: () =>
      variantCount() < 2
        ? []
        : [
            {
              inputs: [
                { key: VARIANT_KEY },
                { joint: '/' },
                { key: SHIFT_KEY },
                { joint: '+' },
                { key: VARIANT_KEY },
              ],
              does: deps.chosen().thing === 'group' ? words.mouse.redraws : words.mouse.variants,
            },
          ],
    reset() {
      variant = 0;
      drawnShown = null;
      shownVariants = [];
      shownVariant = null;
      offeredHere = true;
    },
  };
}

/** `value` counted round `count`, never below 0. */
function mod(value: number, count: number): number {
  return ((value % count) + count) % count;
}
