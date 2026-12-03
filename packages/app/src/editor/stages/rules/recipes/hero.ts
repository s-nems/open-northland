import { isFigure } from '@open-northland/editor/objects';
import { type GroupChoice, groupMembers } from '@open-northland/editor/rules';
import { type Group, type GroupId, idNumber, type Unit, type UnitId } from '@open-northland/map-format';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createNote } from '../../../controls/note.js';
import { shownLabel } from '../../../reading/names.js';
import { unitAt } from '../../../rule-lines/map-picks.js';
import { createShowOnMap, placeAround } from '../../../shell/map/show-on-map.js';
import { playedPairs } from '../../../units/played.js';
import { field, selectControl } from '../form/fields.js';
import type { FormControl, RecipeContext } from './fields/form.js';

/** A character or troop: a people group of the map, or a placed person picked on the map. */
export type HeroDraft = { readonly held: GroupId } | { readonly unit: UnitId } | null;

/** The hero field of a form, and the group it names. */
export interface HeroField extends FormControl {
  /** The group the draft names: a held one, or a new one of the picked person; null while unset. */
  choice(): GroupChoice | null;
}

const PICKED = 'picked';

/**
 * „Postać”: a people group of the map, or a person picked on the map, who goes into a new group of
 * their own named `group` unless the group they stand in holds them alone. A person picked out of a
 * larger group moves to the new one, which the note under the field says.
 */
export function heroField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    /** The armed banner's line. */
    readonly banner: string;
    /** The new group's name. */
    readonly group: string;
    readonly read: () => HeroDraft;
    readonly put: (hero: HeroDraft) => void;
    /** After a person was picked on the map. */
    readonly picked?: (unit: Unit) => void;
  },
): HeroField {
  const said = ctx.words.rules.recipes.hero;
  const script = () => ctx.scope.script;
  const quoted = (text: string) => formatMessage(ctx.words.rules.vocabulary.values.quoted, { text });
  const groupName = (group: Group) =>
    shownLabel(group.label) ??
    formatMessage(ctx.words.rules.slots.groupNumber, { number: idNumber(group.id) });
  const unitOf = (id: UnitId): Unit | undefined => script().units.find((each) => each.id === id);
  /** A person or a monster by the trade the content plays it as, anything else by its kind. */
  const tradeOf = (unit: Unit): string => {
    const { names } = ctx.reading;
    const pair = isFigure(unit) ? playedPairs(script(), names.people)(unit) : undefined;
    return pair === undefined ? unit.kind : names.content('job', pair.job);
  };
  const unitName = (unit: Unit): string =>
    formatMessage(said.picked, {
      job: tradeOf(unit),
      seat: unit.seat === 'wild' ? '' : unit.seat,
      x: unit.hx,
      y: unit.hy,
    });
  /** The group a picked person's own group is: held where it holds that person alone. */
  const ownGroup = (unit: Unit): Group | undefined => {
    const id = 'group' in unit ? unit.group : undefined;
    const group = script().groups.find((each) => each.id === id);
    const members = group === undefined ? [] : (groupMembers(script().units).get(group.id) ?? []);
    return members.length === 1 ? group : undefined;
  };
  const choice = (): GroupChoice | null => {
    const hero = options.read();
    if (hero === null) return null;
    if ('held' in hero)
      return script().groups.some((group) => group.id === hero.held && group.kind === 'people') ? hero : null;
    const unit = unitOf(hero.unit);
    if (unit === undefined) return null;
    const alone = ownGroup(unit);
    return alone === undefined ? { label: options.group, members: [unit.id] } : { held: alone.id };
  };
  const select = selectControl<null>({
    key: options.key,
    label: options.label,
    read: () => {
      const held = options.read();
      if (held === null || choice() === null) return '';
      return 'held' in held ? held.held : PICKED;
    },
    choices: () => {
      const held = options.read();
      const unit = held !== null && 'unit' in held ? unitOf(held.unit) : undefined;
      return [
        { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
        ...script()
          .groups.filter((group) => group.kind === 'people')
          .map((group) => ({ id: group.id, label: groupName(group) })),
        ...(unit === undefined ? [] : [{ id: PICKED, label: unitName(unit) }]),
      ];
    },
    write: (id) => {
      const group = script().groups.find((each) => each.id === id);
      if (group !== undefined) options.put({ held: group.id });
      ctx.changed();
    },
  });
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.append(said.pick);
  setTip(pick, said.tip);
  pick.addEventListener('click', () => {
    const back = () => pick.focus({ preventScroll: true });
    ctx.map.arm({
      purpose: options.banner,
      mouse: ctx.words.rules.slots.mice.members,
      drag: null,
      stays: true,
      picked: (at) => {
        const found = unitAt(script().units, isFigure, at);
        const unit = found === null ? undefined : unitOf(found);
        if (unit === undefined) {
          ctx.toast(said.noPerson);
          return;
        }
        ctx.map.release();
        options.put({ unit: unit.id });
        options.picked?.(unit);
        ctx.changed();
        back();
      },
      cancelled: back,
    });
  });
  const shown = createShowOnMap(ctx.words.shell);
  const line = element('span', 'editor-recipe__place');
  line.append(select.element, shown.element, pick);
  const moves = element('p', 'editor-note');
  const root = element('div', 'editor-recipe__fields');
  root.append(field(options.label, line, null, createNote()).element, moves);
  return {
    element: root,
    choice,
    show() {
      select.show(null, true);
      const held = options.read();
      const unit = held !== null && 'unit' in held ? unitOf(held.unit) : undefined;
      const chosen = choice();
      const members =
        chosen === null
          ? []
          : 'held' in chosen
            ? (groupMembers(script().units).get(chosen.held) ?? [])
            : chosen.members.flatMap((id) => unitOf(id) ?? []);
      const around = placeAround(members);
      shown.set(around === null ? null : () => ctx.map.showPlace(around));
      const from =
        unit !== undefined && 'group' in unit
          ? script().groups.find((each) => each.id === unit.group)
          : undefined;
      const moving = unit !== undefined && from !== undefined && ownGroup(unit) === undefined;
      write(
        moves,
        moving
          ? formatMessage(said.moves, { group: quoted(groupName(from)), name: quoted(options.group) })
          : '',
      );
      setHidden(moves, !moving);
    },
  };
}
