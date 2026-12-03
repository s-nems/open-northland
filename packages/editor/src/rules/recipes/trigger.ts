import type { Seat } from '@open-northland/data';
import type { AreaId, ConditionLine, RuleId, TributeId } from '@open-northland/map-format';
import { doneAtStart } from '../script/rules.js';
import type { GroupChoice, PlaceChoice, RecipeWriter } from './writer.js';

/** Who reaching an area counts: anyone of a seat, a person or a vehicle, or someone of a people group. */
export type Reacher = { readonly seat: Seat } | { readonly group: GroupChoice };

/**
 * When a recipe's rule fires, the one list every recipe offers: at the start, after a time of play,
 * once another rule has fired (one the condition waits for, `doneAtStart`), once a seat has met
 * another, once `who` stands in an area, once a tribute of the map is paid, once nobody of a people
 * group lives, or once a seat is out of the game.
 */
export type Trigger =
  | { readonly kind: 'start' }
  | { readonly kind: 'time'; readonly seconds: number }
  | { readonly kind: 'rule'; readonly rule: RuleId }
  | { readonly kind: 'met'; readonly player: Seat; readonly other: Seat }
  | { readonly kind: 'reached'; readonly who: Reacher; readonly area: PlaceChoice<'area'> }
  | { readonly kind: 'tribute'; readonly tribute: TributeId }
  | { readonly kind: 'died'; readonly people: GroupChoice }
  | { readonly kind: 'defeated'; readonly player: Seat };

/** The kinds of {@link Trigger}, in the order a form lists them. */
export const TRIGGER_KINDS = [
  'start',
  'time',
  'reached',
  'rule',
  'met',
  'tribute',
  'died',
  'defeated',
] as const satisfies readonly Trigger['kind'][];

/** The conditions `trigger` waits for, what it names made or checked through `writer`; null once the
 *  map ran out of room for it or lost what it names. A start waits for nothing, so its rule, on at the
 *  start, fires at the first check. */
export function triggerLines(writer: RecipeWriter, trigger: Trigger): readonly ConditionLine[] | null {
  switch (trigger.kind) {
    case 'start':
      return [];
    case 'time':
      return [{ kind: 'timePassed', seconds: trigger.seconds }];
    case 'rule': {
      const rule = writer.rule(trigger.rule, (held) => doneAtStart(held) === null);
      return rule === null ? null : [{ kind: 'ruleLastHeld', rule }];
    }
    case 'met':
      return [{ kind: 'seatMet', seer: trigger.player, seen: trigger.other }];
    case 'reached': {
      const area = writer.place(trigger.area);
      const line = area === null ? null : reachedLine(writer, trigger.who, area);
      return line === null ? null : [line];
    }
    case 'tribute': {
      const tribute = writer.heldTribute(trigger.tribute);
      return tribute === null ? null : [{ kind: 'tributePaid', tribute }];
    }
    case 'died': {
      const people = writer.group(trigger.people, 'people');
      return people === null ? null : [{ kind: 'groupGone', group: people }];
    }
    case 'defeated':
      return [{ kind: 'seatDefeated', seat: trigger.player }];
  }
}

/** „gracz … ma kogoś w obszarze …” or „ktoś z grupy … jest w obszarze …”; null once the group is gone
 *  or the map ran out of room for it. */
function reachedLine(writer: RecipeWriter, who: Reacher, area: AreaId): ConditionLine | null {
  if ('seat' in who) return { kind: 'seatInArea', seat: who.seat, area };
  const people = writer.group(who.group, 'people');
  return people === null ? null : { kind: 'groupInArea', group: people, area };
}
