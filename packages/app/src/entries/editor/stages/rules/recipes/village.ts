import type { Seat } from '@open-northland/data/map-format';
import { seatEligibility } from '@open-northland/editor/players';
import { villageJoins } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import {
  computerSeat,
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
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

interface Draft {
  village: Seat | null;
  player: Seat | null;
  trigger: TriggerDraft;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Wioska się przyłącza” (RULES.md section 5, recipe 9): the village's seat, who takes it over, when,
 *  and a page. */
export function createVillageForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.village;
  const blank = (): Draft => ({
    village: null,
    player: null,
    trigger: blankTrigger('met'),
    page: 'new',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const village = (): Seat | null => {
    const seat = draft.village ?? computerSeat(ctx.scope, player());
    return seated(ctx.scope, seat) ? seat : null;
  };
  const villageField = seatField(ctx, 'recipe.village.village', said.village, village, (seat) => {
    draft.village = seat;
  });
  const playerField = seatField(ctx, 'recipe.village.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.village.trigger',
    recipe: own.names.village,
    kinds: ['met', 'reached', 'rule'],
    draft: () => draft.trigger,
    seats: { player, other: village },
  });
  const page = pageField(ctx, {
    key: 'recipe.village.page',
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
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const takes = element('p', 'editor-note');
  // A seat a person may take in the room loses everything to the take-over.
  // What is left of the village: a seat that can die is out of the game, and the match may end.
  const left = element('p', 'editor-note');
  const ends = element('p', 'editor-note');
  write(ends, said.lobbyEnds);
  const person = element('p', 'editor-note');
  const seats = element('div', 'editor-addon__grid');
  seats.append(villageField.element, playerField.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(seats, sameSeat, takes, left, ends, person, trigger.element, page.element);
  const apart = (): boolean => village() === null || village() !== player();

  return {
    players: true,
    element: root,
    show() {
      for (const control of [villageField, playerField, trigger, page]) control.show();
      setHidden(sameSeat, apart());
      const [from, to] = [village(), player()];
      const { names } = ctx.reading;
      const known = from !== null && to !== null && apart();
      write(
        takes,
        known
          ? formatMessage(said.takes, {
              player: names.seatText(to),
              village: names.seatText(from),
            })
          : '',
      );
      setHidden(takes, !known);
      const { script } = ctx.scope;
      const entry = script.seats.find((row) => row.seat === from);
      const mortal = entry !== undefined && entry.neverDies !== true;
      write(
        left,
        known ? formatMessage(mortal ? said.out : said.stays, { village: names.seatText(from) }) : '',
      );
      setHidden(left, !known);
      setHidden(ends, !known || !mortal || script.lobby === undefined);
      const claimable =
        script.lobby !== undefined && entry !== undefined && seatEligibility(script, entry).claimable;
      write(
        person,
        claimable && from !== null
          ? formatMessage(said.lobbyPerson, { village: names.seatText(from, 'oblique') })
          : '',
      );
      setHidden(person, !claimable);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (village() === null || !apart()) parts.push(said.parts.village);
      if (player() === null) parts.push(said.parts.player);
      parts.push(...trigger.missing());
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const [from, to] = [village(), player()];
      const when = trigger.trigger();
      if (from === null || to === null || when === null)
        throw new Error('rules: the village recipe misses a field');
      return villageJoins(
        ctx.model,
        ctx.scope.subMap,
        { village: from, player: to, trigger: when, page: pageChoice(draft) },
        { folder: own.names.village, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => trigger.places(),
    reset() {
      draft = blank();
    },
  };
}
