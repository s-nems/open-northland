import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { NO_OBJECT } from '@open-northland/editor/model';
import {
  MAX_PASSAGE_OBJECTS,
  openPath,
  type PassageObjects,
  type PlaceChoice,
} from '@open-northland/editor/rules';
import { hexDistanceBetween } from '@open-northland/sim';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { nodePlace, showOnMapButton } from '../../../shell/map/show-on-map.js';
import { noteLine } from '../listing.js';
import { choiceField, type RecipeContext, switchField } from './fields/form.js';
import { type PageDraft, pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { humanSeat } from './fields/seats.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** A click with no object drawn under it takes the object anchored nearest it this many hexes away at
 *  most, as a click on a group's member does. An editor design value. */
const OBJECT_REACH = 2;
const POINTS = 'points';
const AREA = 'area';
const REMOVE = 'remove';
const REPLACE = 'replace';

/** A node an object stands on, as the author picked it. */
interface Picked {
  readonly hx: number;
  readonly hy: number;
}

interface Draft {
  kind: PassageObjects['kind'];
  objects: Picked[];
  replace: boolean;
  replacement: string | null;
  area: PlaceChoice<'area'> | null;
  trigger: TriggerDraft;
  sound: boolean;
  soundId: number | null;
  soundPoint: PlaceChoice<'point'> | null;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Otwórz przejście”: the objects picked on the map or every object of
 *  an area, when the way opens, a sound and a page. */
export function createPassageForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.passage;
  const blank = (): Draft => ({
    kind: POINTS,
    objects: [],
    replace: false,
    replacement: null,
    area: null,
    trigger: blankTrigger('reached'),
    sound: false,
    soundId: null,
    soundPoint: null,
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const terrain = () => ctx.scope.terrain;
  /** The index of node `(hx, hy)` in the terrain's node lanes; null off the map. */
  const nodeOf = (hx: number, hy: number): number | null => {
    const { width, height } = terrain();
    const across = width * HALF_CELLS_PER_CELL;
    return hx < 0 || hy < 0 || hx >= across || hy >= height * HALF_CELLS_PER_CELL ? null : hy * across + hx;
  };
  /** The name of the object standing on node `(hx, hy)`; null where none stands now. */
  const objectName = (hx: number, hy: number): string | null => {
    const node = nodeOf(hx, hy);
    const { lanes, names } = terrain();
    const type = node === null ? NO_OBJECT : (lanes.objectType[node] ?? NO_OBJECT);
    const name = type === NO_OBJECT ? undefined : names.objects[type];
    return name === undefined ? null : ctx.reading.names.content('landscape', name);
  };
  /** The objects the draft holds that still stand: an object another stage took away reads as not
   *  chosen. */
  const standing = (): readonly Picked[] => draft.objects.filter(({ hx, hy }) => objectName(hx, hy) !== null);
  /** The object anchored nearest `at` within {@link OBJECT_REACH} hexes. */
  const nearest = (at: Tile): Picked | null => {
    let best: { readonly at: Picked; readonly distance: number } | null = null;
    for (let hy = at.row - OBJECT_REACH; hy <= at.row + OBJECT_REACH; hy++) {
      for (let hx = at.col - 2 * OBJECT_REACH; hx <= at.col + 2 * OBJECT_REACH; hx++) {
        const distance = hexDistanceBetween(hx, hy, at.col, at.row);
        if (distance > OBJECT_REACH || objectName(hx, hy) === null) continue;
        if (best === null || distance < best.distance) best = { at: { hx, hy }, distance };
      }
    }
    return best?.at ?? null;
  };

  const kind = choiceField(
    ctx,
    'recipe.passage.kind',
    said.objects,
    () => [
      { id: POINTS, label: said.kinds.points },
      { id: AREA, label: said.kinds.area },
    ],
    () => draft.kind,
    (id) => {
      draft.kind = id === AREA ? AREA : POINTS;
    },
  );
  const change = choiceField(
    ctx,
    'recipe.passage.change',
    said.change,
    () => [
      { id: REMOVE, label: said.changes.remove },
      { id: REPLACE, label: said.changes.replace },
    ],
    () => (draft.replace ? REPLACE : REMOVE),
    (id) => {
      draft.replace = id === REPLACE;
    },
  );
  const replacement = choiceField(
    ctx,
    'recipe.passage.replacement',
    said.replacement,
    () => [
      { id: '', label: own.field.choose, disabled: true },
      ...ctx.choices.landscapes.map((choice) => ({
        id: choice.slug,
        label: ctx.reading.names.content('landscape', choice.slug),
      })),
    ],
    () => draft.replacement ?? '',
    (slug) => {
      draft.replacement = slug;
    },
  );
  const replacing = element('div', 'editor-addon__grid');
  replacing.append(change.element, replacement.element);
  const list = element('ul', 'editor-recipe__objects');
  const none = noteLine(said.none);
  const most = noteLine(formatMessage(said.most, { max: MAX_PASSAGE_OBJECTS }));
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.setAttribute(KEY_ATTRIBUTE, 'recipe.passage.pick');
  pick.append(said.pick);
  setTip(pick, said.pickTip);
  /** Add the object at `at`, or take it off the list where it is on it already, saying which. */
  const toggle = (at: Picked | null): void => {
    const name = at === null ? null : objectName(at.hx, at.hy);
    if (at === null || name === null) {
      ctx.toast(said.noObject);
      return;
    }
    const held = draft.objects.findIndex((each) => each.hx === at.hx && each.hy === at.hy);
    if (held >= 0) {
      draft.objects.splice(held, 1);
      ctx.toast(formatMessage(said.removed, { name }));
    } else if (standing().length >= MAX_PASSAGE_OBJECTS) {
      ctx.toast(formatMessage(said.full, { max: MAX_PASSAGE_OBJECTS }));
      return;
    } else {
      draft.objects = [...standing(), at];
      ctx.toast(formatMessage(said.added, { name }));
    }
    ctx.changed();
  };
  pick.addEventListener('click', () => {
    const back = () => pick.focus({ preventScroll: true });
    ctx.map.arm({
      purpose: said.banner,
      mouse: said.mouse,
      end: ctx.words.rules.slots.endPick,
      drag: null,
      stays: true,
      picked: (at, _size, press) => {
        const drawn = ctx.map.objectAt(press.clientX, press.clientY);
        toggle(drawn === null ? nearest(at) : { hx: drawn.col, hy: drawn.row });
      },
      // Enter on the banner takes the object nearest the middle of the view.
      enter: (at) => toggle(nearest(at)),
      cancelled: back,
    });
  });
  const area = placeField(ctx, {
    key: 'recipe.passage.area',
    label: said.area,
    kind: 'area',
    recipe: own.names.passage,
    proposed: said.areaProposed,
    read: () => draft.area,
    write: (choice) => {
      draft.area = choice;
    },
  });
  const edge = noteLine(said.edge);
  const trigger = triggerFields(ctx, {
    key: 'recipe.passage.trigger',
    recipe: own.names.passage,
    draft: () => draft.trigger,
    seats: { player: () => humanSeat(ctx.scope), other: () => null },
    except: ['start'],
  });
  const sound = switchField(
    ctx,
    'recipe.passage.sound',
    said.sound,
    () => draft.sound,
    (on) => {
      draft.sound = on;
    },
  );
  const soundId = choiceField(
    ctx,
    'recipe.passage.soundId',
    said.soundId,
    () => ctx.choices.sounds.map((choice) => ({ id: String(choice.id), label: choice.name })),
    () => (draft.soundId === null ? '' : String(draft.soundId)),
    (id) => {
      draft.soundId = ctx.choices.sounds.find((choice) => String(choice.id) === id)?.id ?? draft.soundId;
    },
  );
  const soundPoint = placeField(ctx, {
    key: 'recipe.passage.soundPoint',
    label: said.soundPoint,
    kind: 'point',
    recipe: own.names.passage,
    proposed: said.soundProposed,
    read: () => draft.soundPoint,
    write: (choice) => {
      draft.soundPoint = choice;
    },
  });
  const page = pageField(ctx, {
    key: 'recipe.passage.page',
    label: said.page,
    optional: true,
    read: () => draft,
    write: (next) => {
      draft.page = next;
    },
    title: (text) => {
      draft.title = text;
    },
    body: (text) => {
      draft.body = text;
    },
  });
  const objects = element('div', 'editor-recipe__fields');
  objects.append(list, none, pick, most, replacing, noteLine(said.replaceNote));
  const sounds = element('div', 'editor-addon__grid');
  sounds.append(sound.element, soundId.element, soundPoint.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(kind.element, objects, area.element, edge, trigger.element, sounds, page.element);

  /** The list of picked objects, each with the button that takes it off. */
  function showObjects(): void {
    const held = standing();
    list.replaceChildren(
      ...held.map((at) => {
        const item = element('li', 'editor-recipe__amount');
        const name = objectName(at.hx, at.hy) ?? '';
        const label = element('span', 'editor-recipe__amount-name');
        write(label, formatMessage(said.object, { name, x: at.hx, y: at.hy }));
        const remove = button('editor-addon__remove', GLYPH.close);
        const tip = formatMessage(said.remove, { name });
        remove.setAttribute('aria-label', tip);
        setTip(remove, tip);
        remove.addEventListener('click', () => {
          draft.objects = held.filter((each) => each !== at);
          ctx.changed();
          pick.focus();
        });
        const show = showOnMapButton(ctx.words.shell, () => ctx.map.showPlace(nodePlace(at.hx, at.hy)), name);
        item.append(label, show, remove);
        return item;
      }),
    );
    setHidden(list, held.length === 0);
    setHidden(none, held.length > 0);
  }

  /** What the draft removes, or null while it names nothing that stands. */
  function removed(): PassageObjects | null {
    if (draft.kind === AREA) {
      const where = liveChoice(ctx, draft.area);
      return where === null ? null : { kind: AREA, area: where };
    }
    const held = standing();
    return held.length === 0
      ? null
      : {
          kind: POINTS,
          // Each point takes its object's name, so the preview says which object goes.
          points: held.map(({ hx, hy }) => ({
            place: { kind: 'point', hx, hy },
            label: objectName(hx, hy) ?? said.pointProposed,
          })),
          replacement: draft.replace ? draft.replacement : null,
        };
  }
  const soundOf = () => {
    const at = liveChoice(ctx, draft.soundPoint);
    return !draft.sound || draft.soundId === null || at === null ? null : { sound: draft.soundId, point: at };
  };

  return {
    players: true,
    element: root,
    show() {
      kind.show();
      const points = draft.kind === POINTS;
      setHidden(objects, !points);
      setHidden(area.element, points);
      setHidden(edge, points);
      if (points) showObjects();
      else area.show();
      change.show();
      setHidden(replacement.element, !draft.replace);
      if (draft.replace) replacement.show();
      trigger.show();
      sound.show();
      for (const control of [soundId, soundPoint]) {
        setHidden(control.element, !draft.sound);
        if (draft.sound) control.show();
      }
      page.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (removed() === null) parts.push(draft.kind === AREA ? said.parts.area : said.parts.objects);
      if (draft.kind === POINTS && draft.replace && draft.replacement === null)
        parts.push(said.parts.replacement);
      parts.push(...trigger.missing());
      if (draft.sound && draft.soundId === null) parts.push(said.parts.sound);
      if (draft.sound && liveChoice(ctx, draft.soundPoint) === null) parts.push(said.parts.soundPoint);
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const what = removed();
      const when = trigger.trigger();
      if (what === null || when === null) throw new Error('rules: the passage recipe misses a field');
      return openPath(
        ctx.model,
        ctx.scope.subMap,
        { objects: what, trigger: when, sound: soundOf(), page: pageChoice(draft) },
        { folder: own.names.passage, rule: said.rule, page: said.pageLabel },
      );
    },
    places(): readonly PlaceMark[] {
      const marks: (PlaceMark | null)[] =
        draft.kind === AREA
          ? [placeMark(ctx, draft.area, said.areaProposed)]
          : standing().map(({ hx, hy }) => ({
              kind: 'point',
              hx,
              hy,
              size: 0,
              label: objectName(hx, hy) ?? said.pointProposed,
              lit: true,
            }));
      if (draft.sound) marks.push(placeMark(ctx, draft.soundPoint, said.soundProposed));
      return [...marks, ...trigger.places()].flatMap((mark) => (mark === null ? [] : [mark]));
    },
    reset() {
      draft = blank();
    },
  };
}
