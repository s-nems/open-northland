import {
  firstNode,
  heldPlace,
  madePlace,
  type PlaceChoice,
  type PlaceKind,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { Place } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setTip } from '@open-northland/ui/parts/dom';
import { createNote } from '../../../../controls/note.js';
import type { PlaceMark, RouteMark } from '../../../../marks/layer.js';
import { markPlace } from '../../../../marks/rule-marks.js';
import { shownLabel } from '../../../../reading/names.js';
import { placeWhere } from '../../../../rule-lines/entries.js';
import { pickPlace } from '../../../../rule-lines/map-picks.js';
import { createShowOnMap } from '../../../../shell/map/show-on-map.js';
import { field, selectControl } from '../../form/fields.js';
import type { Draftless, FormControl, RecipeContext } from './form.js';

/** The place the draft holds, as a mark the map draws while the form shows. */
export function placeMark(ctx: RecipeContext, choice: PlaceChoice | null, label: string): PlaceMark | null {
  if (choice === null) return null;
  const place = 'held' in choice ? ctx.reading.names.place(choice.held) : choice.place;
  if (place === undefined || place.kind === 'route') return null;
  const size = place.kind === 'area' ? place.range : place.kind === 'square' ? place.range : 0;
  const name = 'held' in choice ? (ctx.reading.names.place(choice.held)?.label ?? label) : choice.label;
  return { kind: place.kind, hx: place.hx, hy: place.hy, size, label: name, lit: true };
}

/** The route the draft holds, as a mark the map draws while the form shows. */
export function routeMark(
  ctx: RecipeContext,
  choice: PlaceChoice<'route'> | null,
  label: string,
): RouteMark | null {
  if (choice === null) return null;
  const held = 'held' in choice ? ctx.reading.names.place(choice.held) : undefined;
  const nodes = 'held' in choice ? (held?.kind === 'route' ? held.nodes : null) : choice.place.nodes;
  if (nodes === null) return null;
  return { kind: 'route', nodes, label: 'held' in choice ? (held?.label ?? label) : choice.label, lit: true };
}

/**
 * `choice` as long as what it names stands on the map: a place of the map another stage or an undo
 * took away reads as not chosen, so the form asks for it again and never writes a rule that names it.
 */
export function liveChoice<Kind extends PlaceKind>(
  ctx: RecipeContext,
  choice: PlaceChoice<Kind> | null,
): PlaceChoice<Kind> | null {
  if (choice === null || !('held' in choice)) return choice;
  return ctx.reading.names.place(choice.held) === undefined ? null : choice;
}

/** The value of a new place the draft holds in a place field's list. */
const MADE = 'made';

/**
 * A place of `kind` (a select plus „Wskaż na mapie”, the same pick as a slot): one the map holds, or a
 * new one picked on the map and named in the pick's dialog, which the recipe makes with its rules in one
 * step.
 */
export function placeField<Kind extends PlaceKind>(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly kind: Kind;
    /** The recipe's name, which the armed banner starts with. */
    readonly recipe: string;
    /** The name the pick's dialog proposes. */
    readonly proposed: string;
    readonly read: () => PlaceChoice<Kind> | null;
    readonly write: (choice: PlaceChoice<Kind>) => void;
  },
): FormControl {
  const own = ctx.words.rules.recipes.field;
  const values = { words: ctx.words.rules, reading: ctx.reading };
  const nameOf = (place: Place): string => shownLabel(place.label) ?? placeWhere(place, values);
  const select = selectControl<Draftless>({
    key: options.key,
    label: options.label,
    read: () => {
      const choice = liveChoice(ctx, options.read());
      return choice === null ? '' : 'held' in choice ? choice.held : MADE;
    },
    choices: () => {
      const held = options.read();
      return [
        { id: '', label: own.choose, disabled: true },
        ...ctx.scope.script.places
          .filter((place) => place.kind === options.kind)
          .map((place) => ({ id: place.id, label: nameOf(place) })),
        ...(held !== null && 'place' in held
          ? [{ id: MADE, label: formatMessage(own.made, { name: held.label }) }]
          : []),
      ];
    },
    write: (id) => {
      const place = ctx.scope.script.places.find((each) => each.id === id);
      const choice = place === undefined ? null : heldPlace(place, options.kind);
      if (choice !== null) options.write(choice);
      ctx.changed();
    },
  });
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.append(own.pick);
  setTip(pick, own.pick);
  pick.addEventListener('click', () => {
    const texts = {
      purpose: formatMessage(own.banner, { recipe: options.recipe, field: options.label }),
      detail: formatMessage(own.bannerTip, { field: options.label }),
      proposed: options.proposed,
    };
    pickPlace(
      ctx.picks,
      options.kind,
      texts,
      (place, label, left) => {
        // The field only drafts a place, which a drawing the author left does not hold.
        if (left) return false;
        const choice = madePlace(place, options.kind, label);
        if (choice !== null) options.write(choice);
        const at = firstNode(place);
        ctx.map.reveal(at.hx, at.hy);
        ctx.changed();
        return choice !== null;
      },
      () => pick.focus({ preventScroll: true }),
    );
  });
  const shown = createShowOnMap(ctx.words.shell);
  const line = element('span', 'editor-recipe__place');
  line.append(select.element, shown.element, pick);
  const note = createNote();
  const holder = field(options.label, line, null, note).element;
  return {
    element: holder,
    show() {
      select.show(null, true);
      const mark = placeMark(ctx, liveChoice(ctx, options.read()), options.label);
      shown.set(
        mark === null ? null : () => ctx.map.showPlace(markPlace(mark, ctx.picks.nodes)),
        mark?.label,
      );
    },
  };
}
