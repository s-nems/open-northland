import type { Group, GroupId, Seat, Unit, UnitId } from '@open-northland/data/map-format';
import {
  defeatOnDeath,
  endsByLastStanding,
  type GroupChoice,
  groupMembers,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote } from '../../../shell/note.js';
import { field, selectControl } from '../addons/fields.js';
import { noteLine } from '../listing.js';
import { unitAt } from '../slots/map-picks.js';
import {
  humanSeat,
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  type RecipeContext,
  seated,
  seatField,
} from './fields.js';
import type { RecipeView } from './view.js';

/** The character: a people group of the map, or a placed person picked on the map. */
type Hero = { readonly held: GroupId } | { readonly unit: UnitId } | null;

interface Draft {
  hero: Hero;
  loser: Seat | null;
  page: PageDraft;
  title: string;
  body: string;
}

const PICKED = 'picked';

/** „Porażka po śmierci postaci” (RULES.md section 5, recipe 2): the character, who loses, the page. */
export function createDefeatForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.defeat;
  const script = () => ctx.scope.script;
  const blank = (): Draft => ({ hero: null, loser: null, page: 'new', title: said.pageLabel, body: '' });
  let draft = blank();
  const quoted = (text: string) => formatMessage(ctx.words.rules.vocabulary.values.quoted, { text });
  const groupName = (group: Group) =>
    group.label ?? formatMessage(ctx.words.rules.slots.groupNumber, { number: group.number });
  const unitOf = (id: UnitId): Unit | undefined => script().units.find((each) => each.id === id);
  const unitName = (unit: Unit): string =>
    formatMessage(said.picked, {
      job: 'job' in unit ? ctx.reading.names.content('job', unit.job) : unit.kind,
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
  const heroChoice = (): GroupChoice | null => {
    const { hero } = draft;
    if (hero === null) return null;
    if ('held' in hero)
      return script().groups.some((group) => group.id === hero.held && group.kind === 'people') ? hero : null;
    const unit = unitOf(hero.unit);
    if (unit === undefined) return null;
    const alone = ownGroup(unit);
    return alone === undefined ? { label: said.heroGroup, members: [unit.id] } : { held: alone.id };
  };

  const heroNote = createNote();
  const hero = selectControl<null>({
    key: 'recipe.defeat.hero',
    label: said.hero,
    read: () => {
      const { hero: held } = draft;
      if (held === null || heroChoice() === null) return '';
      return 'held' in held ? held.held : PICKED;
    },
    choices: () => {
      const { hero: held } = draft;
      const unit = held !== null && 'unit' in held ? unitOf(held.unit) : undefined;
      return [
        { id: '', label: own.field.choose, disabled: true },
        ...script()
          .groups.filter((group) => group.kind === 'people')
          .map((group) => ({ id: group.id, label: groupName(group) })),
        ...(unit === undefined ? [] : [{ id: PICKED, label: unitName(unit) }]),
      ];
    },
    write: (id) => {
      const group = script().groups.find((each) => each.id === id);
      if (group !== undefined) draft.hero = { held: group.id };
      ctx.changed();
    },
  });
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.append(said.pickHero);
  setTip(pick, said.heroTip);
  pick.addEventListener('click', () => {
    const back = () => pick.focus({ preventScroll: true });
    ctx.map.arm({
      purpose: said.banner,
      mouse: ctx.words.rules.slots.mice.members,
      drag: null,
      stays: true,
      picked: (at) => {
        const found = unitAt(script().units, (unit) => unit.kind === 'person', at);
        const unit = found === null ? undefined : unitOf(found);
        if (unit === undefined) {
          ctx.toast(said.noPerson);
          return;
        }
        ctx.map.release();
        draft.hero = { unit: unit.id };
        if (draft.loser === null && unit.seat !== 'wild' && seated(ctx.scope, unit.seat))
          draft.loser = unit.seat;
        ctx.changed();
        back();
      },
      cancelled: back,
    });
  });
  const heroLine = element('span', 'editor-recipe__place');
  heroLine.append(hero.element, pick);
  const heroField = field(said.hero, heroLine, null, heroNote).element;
  const moves = element('p', 'editor-note');

  const loser = seatField(
    ctx,
    'recipe.defeat.loser',
    said.loser,
    () => draft.loser ?? humanSeat(ctx.scope),
    (seat) => {
      draft.loser = seat;
    },
  );
  const page = pageField(ctx, {
    key: 'recipe.defeat.page',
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
  // On a map with a lobby the defeat changes how the whole room's match ends.
  const lobby = element('div', 'editor-recipe__lobby');
  const root = element('div', 'editor-recipe__fields');
  root.append(heroField, moves, loser.element, page.element, lobby);
  const loserSeat = (): Seat | null => {
    const seat = draft.loser ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };

  return {
    players: true,
    element: root,
    show() {
      hero.show(null, true);
      loser.show();
      page.show();
      const { hero: held } = draft;
      const unit = held !== null && 'unit' in held ? unitOf(held.unit) : undefined;
      const from =
        unit !== undefined && 'group' in unit
          ? script().groups.find((each) => each.id === unit.group)
          : undefined;
      const moving = unit !== undefined && from !== undefined && ownGroup(unit) === undefined;
      write(
        moves,
        moving
          ? formatMessage(said.moves, { group: quoted(groupName(from)), name: quoted(said.heroGroup) })
          : '',
      );
      setHidden(moves, !moving);
      const room = script().lobby !== undefined;
      lobby.replaceChildren(
        ...(room && endsByLastStanding(script()) ? [noteLine(said.lobbyLastStanding)] : []),
        ...(room ? [noteLine(said.lobbyDisable)] : []),
      );
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (heroChoice() === null) parts.push(said.parts.hero);
      if (loserSeat() === null) parts.push(said.parts.loser);
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const heroGroup = heroChoice();
      const seat = loserSeat();
      if (heroGroup === null || seat === null) throw new Error('rules: the defeat recipe misses a field');
      return defeatOnDeath(
        ctx.model,
        ctx.scope.subMap,
        { hero: heroGroup, loser: seat, page: pageChoice(draft) },
        { folder: own.names.defeat, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => [],
    reset() {
      draft = blank();
    },
  };
}
