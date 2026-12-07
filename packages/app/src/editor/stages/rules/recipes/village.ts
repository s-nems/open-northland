import type { Seat } from '@open-northland/data';
import { playsAsMultiplayer, seatEligibility } from '@open-northland/editor/players';
import { type PlaceChoice, type Taken, takeOver } from '@open-northland/editor/rules';
import type { GroupId } from '@open-northland/map-format';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { choiceField, type FormControl, type RecipeContext } from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { groupField, liveGroup } from './fields/things.js';
import { blankOutcome, type OutcomeDraft, outcomeFields } from './outcome.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** What the player takes over, in the order the form lists it. */
const TAKES = ['all', 'area', 'people', 'vehicles'] as const;

interface Draft extends OutcomeDraft {
  taken: Taken['kind'];
  village: Seat | null;
  player: Seat | null;
  area: PlaceChoice<'area'> | null;
  people: GroupId | null;
  vehicles: GroupId | null;
  trigger: TriggerDraft;
}

/** „Wioska się przyłącza”: what joins (a whole seat, what it has in an area, a people group or ships),
 *  who takes it over, when, the next objective and a page. */
export function createVillageForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.village;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel, 'new'),
    taken: 'all',
    village: null,
    player: null,
    area: null,
    people: null,
    vehicles: null,
    trigger: blankTrigger('met'),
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
  const taken = choiceField(
    ctx,
    'recipe.village.taken',
    said.taken,
    () => TAKES.map((id) => ({ id, label: said.takes[id] })),
    () => draft.taken,
    (id) => {
      draft.taken = TAKES.find((each) => each === id) ?? draft.taken;
    },
  );
  const villageField = seatField(ctx, 'recipe.village.village', said.village, village, (seat) => {
    draft.village = seat;
  });
  const playerField = seatField(ctx, 'recipe.village.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const area = placeField(ctx, {
    key: 'recipe.village.area',
    label: said.area,
    kind: 'area',
    recipe: own.names.village,
    proposed: said.areaProposed,
    read: () => draft.area,
    write: (choice) => {
      draft.area = choice;
    },
  });
  const people = groupField(ctx, {
    key: 'recipe.village.people',
    label: said.people,
    kind: 'people',
    read: () => draft.people,
    put: (id) => {
      draft.people = id;
    },
  });
  const vehicles = groupField(ctx, {
    key: 'recipe.village.vehicles',
    label: said.vehicles,
    kind: 'vehicles',
    read: () => draft.vehicles,
    put: (id) => {
      draft.vehicles = id;
    },
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.village.trigger',
    recipe: own.names.village,
    draft: () => draft.trigger,
    seats: { player, other: village },
    except: ['start'],
  });
  const after = outcomeFields(ctx, {
    key: 'recipe.village',
    recipe: own.names.village,
    draft: () => draft,
    parts: { next: true, page: { label: said.page, optional: true } },
    seat: player,
  });
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const takes = element('p', 'editor-note');
  // A seat a person may take in the room loses everything to the take-over.
  // What is left of the village: a seat that can die is out of the game, and the match may end.
  const left = element('p', 'editor-note');
  const ends = noteLine(said.lobbyEnds);
  const person = element('p', 'editor-note');
  const crews = noteLine(said.crews);
  const seats = element('div', 'editor-addon__grid');
  seats.append(
    taken.element,
    villageField.element,
    playerField.element,
    area.element,
    people.element,
    vehicles.element,
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(seats, sameSeat, takes, left, ends, person, crews, trigger.element, after.element);
  /** Whether the take-over names the village's seat. */
  const bySeat = (): boolean => draft.taken === 'all' || draft.taken === 'area';
  const apart = (): boolean => !bySeat() || village() === null || village() !== player();
  const parts: Readonly<Record<Taken['kind'], readonly FormControl[]>> = {
    all: [villageField],
    area: [villageField, area],
    people: [people],
    vehicles: [vehicles],
  };

  /** What the draft hands over, or null while a part is missing. */
  function handed(): Taken | null {
    const from = village();
    switch (draft.taken) {
      case 'all':
        return from === null ? null : { kind: 'all', village: from };
      case 'area': {
        const where = liveChoice(ctx, draft.area);
        return from === null || where === null ? null : { kind: 'area', village: from, area: where };
      }
      case 'people': {
        const group = liveGroup(ctx, draft.people, 'people');
        return group === null ? null : { kind: 'people', group: { held: group } };
      }
      case 'vehicles': {
        const group = liveGroup(ctx, draft.vehicles, 'vehicles');
        return group === null ? null : { kind: 'vehicles', group: { held: group } };
      }
    }
  }

  return {
    players: true,
    element: root,
    show() {
      for (const control of [taken, playerField, trigger, after]) control.show();
      for (const control of [villageField, area, people, vehicles]) {
        const shown = parts[draft.taken].includes(control);
        setHidden(control.element, !shown);
        if (shown) control.show();
      }
      setHidden(sameSeat, apart());
      setHidden(crews, draft.taken !== 'vehicles');
      const [from, to] = [village(), player()];
      const { names } = ctx.reading;
      const whole = draft.taken === 'all' && from !== null && to !== null && apart();
      write(
        takes,
        whole
          ? formatMessage(said.takesAll, { player: names.seatText(to), village: names.seatText(from) })
          : '',
      );
      setHidden(takes, !whole);
      const { script } = ctx.scope;
      const entry = script.seats.find((row) => row.seat === from);
      const mortal = entry !== undefined && entry.neverDies !== true;
      write(
        left,
        whole ? formatMessage(mortal ? said.out : said.stays, { village: names.seatText(from) }) : '',
      );
      setHidden(left, !whole);
      setHidden(ends, !whole || !mortal || !playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap));
      const claimable =
        whole &&
        playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap) &&
        entry !== undefined &&
        seatEligibility(script, entry).claimable;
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
      const gaps: string[] = [];
      if (handed() === null || !apart()) gaps.push(said.parts.taken);
      if (player() === null) gaps.push(said.parts.player);
      gaps.push(...trigger.missing(), ...after.missing());
      return gaps;
    },
    write() {
      const what = handed();
      const to = player();
      const when = trigger.trigger();
      const outcome = after.outcome();
      if (what === null || to === null || when === null || outcome === null)
        throw new Error('rules: the village recipe misses a field');
      return takeOver(
        ctx.model,
        ctx.scope.subMap,
        { taken: what, player: to, trigger: when, after: { next: outcome.next, page: outcome.page } },
        { folder: own.names.village, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => [
      ...trigger.places(),
      ...(draft.taken === 'area' ? [placeMark(ctx, draft.area, said.areaProposed)] : []).flatMap((mark) =>
        mark === null ? [] : [mark],
      ),
    ],
    reset() {
      draft = blank();
    },
  };
}
