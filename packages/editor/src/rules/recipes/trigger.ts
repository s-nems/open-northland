import type { AreaId, GoalLine, RuleId, Seat } from '@open-northland/data/map-format';
import { doneAtStart } from '../script/rules.js';
import type { GroupChoice, PlaceChoice, RecipeWriter } from './writer.js';

/** Who reaching an area counts: anyone of a seat, a person or a vehicle, or someone of a people group. */
export type Reacher = { readonly seat: Seat } | { readonly group: GroupChoice };

/**
 * When a recipe's rule fires (RULES.md section 5): at the start, after a time of play, once another
 * rule has fired (one the condition waits for, `doneAtStart`), once a seat has met another, or once
 * `who` stands in an area.
 */
export type Trigger =
  | { readonly kind: 'start' }
  | { readonly kind: 'time'; readonly seconds: number }
  | { readonly kind: 'rule'; readonly rule: RuleId }
  | { readonly kind: 'met'; readonly player: Seat; readonly other: Seat }
  | { readonly kind: 'reached'; readonly who: Reacher; readonly area: PlaceChoice<'area'> };

/** The conditions `trigger` waits for, what it names made or checked through `writer`; null once the
 *  map ran out of room for it or lost what it names. A start waits for nothing, so its rule, on at the
 *  start, fires at the first check. */
export function triggerLines(writer: RecipeWriter, trigger: Trigger): readonly GoalLine[] | null {
  switch (trigger.kind) {
    case 'start':
      return [];
    case 'time':
      return [{ op: 'TimeGone', seconds: trigger.seconds }];
    case 'rule': {
      const rule = writer.rule(trigger.rule, (held) => doneAtStart(held) === null);
      return rule === null ? null : [{ op: 'IsMissionDone', rule }];
    }
    case 'met':
      return [{ op: 'PlayerSeen', player: trigger.player, otherPlayer: trigger.other }];
    case 'reached': {
      const area = writer.place(trigger.area);
      const line = area === null ? null : reachedLine(writer, trigger.who, area);
      return line === null ? null : [line];
    }
  }
}

/** „gracz … ma kogoś w obszarze …” or „ktoś z grupy … jest w obszarze …”; null once the group is gone
 *  or the map ran out of room for it. */
export function reachedLine(writer: RecipeWriter, who: Reacher, area: AreaId): GoalLine | null {
  if ('seat' in who) return { op: 'FindPosByPlayersMapMoveable', player: who.seat, area };
  const people = writer.group(who.group, 'people');
  return people === null ? null : { op: 'FindPosByHumans', people, area };
}
