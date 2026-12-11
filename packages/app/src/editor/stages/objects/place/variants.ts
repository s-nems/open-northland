import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type Drawn,
  drawnAt,
  drawnLevelAt,
  familyOf,
  type LevelDraw,
  type ScatterContent,
  type ScatterOptions,
  type Sowing,
} from '@open-northland/editor/objects';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import type { AssortmentEntry } from '../catalogue/assortments.js';
import {
  type CatalogueEntry,
  type HerdEntry,
  type LandscapeEntry,
  rarelyPlaced,
  type ShoalEntry,
} from '../catalogue/entries.js';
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

/** What a set's draws are read from: the map and the content a stroke reads, and the catalogue's kinds a
 *  draw shows as. */
export interface SetDrawsDeps {
  readonly scope: MapScopeModel;
  readonly content: ScatterContent;
  readonly byName: ReadonlyMap<string, LandscapeEntry>;
  readonly herds: ReadonlyMap<string, HerdEntry>;
  readonly shoal: ShoalEntry | undefined;
}

/** How many things a set may draw: each graphic at each level its draws name, each species, the shoal. */
function drawCount(sowing: Sowing): number {
  switch (sowing.sows) {
    case 'shoals':
      return 1;
    case 'herds':
      return sowing.parts.length;
    case 'landscape':
      return sowing.parts.reduce(
        (sum, part) => sum + (part.draws?.length ?? new Set(Object.values(part.kinds).flat()).size),
        0,
      );
  }
}

const SHIFT_KEY = 'Shift';
/** The node a set's draw off the map is read at, which the ghost shows until the pointer finds the map. */
const OFF_MAP: MapNode = { hx: 0, hy: 0 };
/** How many draws R tries for another thing of a set than the one shown, so a set whose one thing weighs
 *  nearly all still steps on. */
const OTHER_DRAW_TRIES = 256;

export interface VariantStepperDeps {
  readonly words: EditorMessages['objects'];
  /** The kinds „Postaw” places, whose families a kind steps through. */
  readonly placeable: readonly CatalogueEntry[];
  /** The kind a set shows where none of its draws is known. */
  readonly first: CatalogueEntry;
  /** What a set's draws are read from. */
  readonly sets: SetDrawsDeps;
  /** What „Postaw” places. */
  readonly chosen: () => PlaceChoice;
  /** The options single placing of `set` reads. */
  readonly options: (set: AssortmentEntry) => ScatterOptions;
  /** What `set` sows, whose words say why a node takes none of its things. */
  readonly source: (set: AssortmentEntry) => BrushSource;
  readonly placedLevelOf: KindSettings['placedLevelOf'];
  /** Whether „Postaw” is chosen and places singly. */
  readonly single: () => boolean;
  /** Whether a click of the choice draws what it places: a set, or a kind at „Losowo” of its level. */
  readonly draws: () => boolean;
  readonly toast: (text: string) => void;
  /** A draw stepped: the ghost follows. */
  readonly stepped: () => void;
  /** A kind's next picture `next` was stepped to, which the catalogue shows chosen. */
  readonly stepTo: (next: CatalogueEntry) => void;
  /** Where the draws start, another for every stage opened. */
  readonly seed: number;
}

/** The variants single placing shows and steps through: the pictures of the chosen kind's family, or a
 *  set's draws. */
export interface VariantStepper {
  /** The line under the options that names the variant shown and the key that steps it. */
  readonly element: HTMLElement;
  /** What a click of `set` puts on node `at`, off the map with null. */
  placingAt(set: AssortmentEntry, at: Tile | null): Placing;
  /** The level of `levels` a click puts on node `at` under the draw now, as „Losowo” of a kind's level
   *  draws it. */
  levelAt(levels: readonly LevelDraw[], at: Tile | null): number | undefined;
  /** R steps to the next variant, Shift + R to the one before: a kind's next picture, which the catalogue
   *  shows chosen, a set's next draw. */
  step(by: 1 | -1): void;
  /** The map's objects changed: the next draw follows, so a click after a click places another. */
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
  /** How many draws R and the map's changes stepped past, from `deps.seed`. */
  let draw = 0;
  /** What a set's draw shows at the pointer and its level, null before the ghost asked. */
  let drawnShown: CatalogueEntry | null = null;
  let drawnLevel = 0;
  /** The node a set's draw was last shown at, and whether that node takes any of its things; one that
   *  takes none shows no draw. */
  let drawnNode: MapNode = OFF_MAP;
  let offeredHere = true;
  const nodeOf = (at: Tile | null): MapNode => (at === null ? OFF_MAP : { hx: at.col, hy: at.row });
  /** What `set`'s draw `index` puts on node `at`, or why the node takes none. */
  const drawOf = (set: AssortmentEntry, at: MapNode, index: number) =>
    drawnAt(
      deps.sets.scope,
      deps.sets.content,
      set.assortment.sowing,
      deps.options(set),
      at,
      deps.seed + index,
    );
  /** The catalogue's kind a draw shows as, at its level: one animal of a species, the shoal's fish. */
  const placedOf = (drawn: Drawn): { readonly entry: CatalogueEntry; readonly level: number } | null => {
    const entry =
      drawn.thing === 'landscape'
        ? deps.sets.byName.get(drawn.kind.name)
        : drawn.thing === 'animal'
          ? deps.sets.herds.get(drawn.species)
          : deps.sets.shoal;
    if (entry === undefined) return null;
    return { entry, level: drawn.thing === 'landscape' ? drawn.level : deps.placedLevelOf(entry) };
  };
  /** The family of the kind last asked for, read again only for another kind: the mouse line asks at
   *  every node the pointer crosses. */
  let familyRead: { readonly of: CatalogueEntry; readonly kinds: readonly CatalogueEntry[] } | null = null;
  const familyKinds = (entry: CatalogueEntry): readonly CatalogueEntry[] => {
    if (familyRead?.of !== entry) familyRead = { of: entry, kinds: familyVariants(deps.placeable, entry) };
    return familyRead.kinds;
  };
  /** How many variants R steps through now. */
  const variantCount = (): number => {
    const chosen = deps.chosen();
    return chosen.thing === 'assortment' ? drawCount(chosen.assortment.sowing) : familyKinds(chosen).length;
  };
  /** Whether `set` draws the graphic `name` at more than one level. */
  const drawsLevels = (set: AssortmentEntry, name: string): boolean => {
    const { sowing } = set.assortment;
    if (sowing.sows !== 'landscape') return false;
    const levels = sowing.parts.flatMap((part) =>
      (part.draws ?? []).flatMap((each) => (each.name === name ? [each.level] : [])),
    );
    return new Set(levels).size > 1;
  };
  const show = (): void => {
    const chosen = deps.chosen();
    if (chosen.thing === 'assortment') {
      setHidden(variantLine, !deps.single() || drawnShown === null || !offeredHere);
      if (drawnShown === null) return;
      const levelled = drawnShown.thing === 'landscape' && drawsLevels(chosen, drawnShown.kind.name);
      write(
        variantLine,
        levelled
          ? formatMessage(words.variant.drawnLevel, {
              kind: drawnShown.label,
              level: drawnLevel,
              key: VARIANT_KEY,
            })
          : formatMessage(words.variant.drawn, { kind: drawnShown.label, key: VARIANT_KEY }),
      );
      return;
    }
    const count = variantCount();
    const showing = deps.single() && count > 1;
    setHidden(variantLine, !showing);
    if (!showing) return;
    write(
      variantLine,
      formatMessage(words.variant.line, {
        at: familyKinds(chosen).indexOf(chosen) + 1,
        count,
        kind: chosen.label,
        key: VARIANT_KEY,
      }),
    );
  };
  /** The draw `by` steps on from the one shown that puts another thing of `set` where it was shown, so R
   *  never shows the same again. */
  const otherDraw = (set: AssortmentEntry, by: 1 | -1): number => {
    const key = (drawn: Drawn | { readonly reason: string }): string =>
      'reason' in drawn
        ? drawn.reason
        : drawn.thing === 'landscape'
          ? `${drawn.kind.name}:${drawn.level}`
          : drawn.thing === 'animal'
            ? drawn.species
            : drawn.thing;
    const shown = key(drawOf(set, drawnNode, draw));
    for (let tries = 1; tries <= OTHER_DRAW_TRIES; tries++)
      if (key(drawOf(set, drawnNode, draw + by * tries)) !== shown) return draw + by * tries;
    return draw + by;
  };
  return {
    element: variantLine,
    placingAt(set, at) {
      const fallback = drawnShown ?? deps.first;
      drawnNode = nodeOf(at);
      const drawn = drawOf(set, drawnNode, draw);
      // A node something stands on, or off the map, keeps the draw shown before.
      if ('reason' in drawn) {
        const refusal =
          drawn.reason === 'taken' || at === null ? null : scatterRefusalText(words, deps.source(set), drawn);
        if (offeredHere !== (refusal === null)) {
          offeredHere = refusal === null;
          show();
        }
        const level = drawnShown === null ? deps.placedLevelOf(fallback) : drawnLevel;
        return { entry: fallback, level, owner: null, refusal, drawnFrom: set.label };
      }
      const placed = placedOf(drawn) ?? { entry: fallback, level: deps.placedLevelOf(fallback) };
      if (placed.entry !== drawnShown || placed.level !== drawnLevel || !offeredHere) {
        drawnShown = placed.entry;
        drawnLevel = placed.level;
        offeredHere = true;
        show();
      }
      return { ...placed, owner: null, refusal: null, drawnFrom: set.label };
    },
    levelAt: (levels, at) => drawnLevelAt(levels, nodeOf(at), deps.seed + draw),
    step(by) {
      if (variantCount() < 2) {
        deps.toast(words.variant.one);
        return;
      }
      const chosen = deps.chosen();
      if (chosen.thing === 'assortment') {
        draw = otherDraw(chosen, by);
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
      if (deps.single() && deps.draws()) deps.stepped();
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
              does: deps.chosen().thing === 'assortment' ? words.mouse.redraws : words.mouse.variants,
            },
          ],
    reset() {
      drawnShown = null;
      offeredHere = true;
    },
  };
}

/** `value` counted round `count`, never below 0. */
function mod(value: number, count: number): number {
  return ((value % count) + count) % count;
}
