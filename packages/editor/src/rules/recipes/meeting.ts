import type { PeopleIndex, Seat, SubMapId } from '@open-northland/data';
import type { MapContent } from '../../model/index.js';
import { type Outcome, outcomeLines } from './outcome.js';
import { type TributeOffer, tributeOffer } from './tribute.js';
import { type FolderChoice, type RecipeEdit, type RecipeRule, writeRecipe } from './writer.js';

/** What „Spotkanie plemienia” asks. */
interface Meeting {
  readonly player: Seat;
  readonly other: Seat;
  readonly after: Outcome;
  /** The tribute the meeting opens, the player paying the tribe met; null for none. */
  readonly tribute: Omit<TributeOffer, 'buyer' | 'seller'> | null;
}

/** The names the recipe writes in the author's language: its folder's, the meeting rule's, a new
 *  page's, and the paid rule's and the new tribute's. */
interface MeetingNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
  readonly paid: string;
  readonly tribute: string;
}

/**
 * „Spotkanie plemienia”: one rule, on at start: once the player met the tribe, the area is revealed, the
 * next objective switched on and shown and the page shows, as the corpus's 238 rules of `seatMet`
 * mostly do; where asked it also opens a tribute, whose payment a second rule rewards (`tributeOffer`).
 */
export function meeting(
  map: MapContent,
  subMap: SubMapId | null,
  values: Meeting,
  names: MeetingNames,
  people: PeopleIndex,
): RecipeEdit {
  const { player, other } = values;
  if (player === other) throw new RangeError(`rules: a meeting names two seats, not ${player} twice`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const after = outcomeLines(writer, values.after, names.page);
    const ids = writer.ruleIds(values.tribute === null ? 1 : 2);
    const [id, paid] = ids ?? [];
    const offer =
      values.tribute === null || paid === undefined
        ? undefined
        : tributeOffer(writer, { ...values.tribute, buyer: player, seller: other }, paid, names, people);
    if (after === null || offer === null || id === undefined) return [];
    const met: RecipeRule = {
      id,
      label: names.rule,
      active: true,
      conditions: [{ kind: 'seatMet', seer: player, seen: other }],
      actions: [...after, ...(offer?.opened ?? [])],
    };
    return offer === undefined ? [met] : [met, offer.rule];
  });
}
