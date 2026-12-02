import type { MapScript } from '@open-northland/data';
import { ContentName } from '@open-northland/data';
import { type Group, type GroupId, MAX_LIST_ENTRIES, type TextId } from '@open-northland/data/map-format';
import type { ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type LiftTally, type LostReason, Unstorable, withinCap } from './report.js';
import { isAmount, textIdOf } from './values.js';

export interface GroupContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  /** Called with every text id a group's name is. */
  readonly texts: (id: TextId) => void;
}

type GroupRows = Pick<MapScript, 'humanNames' | 'humanPalettes' | 'tradeAgreements'>;
type GroupFound = { readonly id: GroupId } | { readonly reason: LostReason };
type Trade = NonNullable<Extract<Group, { kind: 'buildings' }>['trades']>[number];

/** The rows of one list, by the group number they belong to, in the order the numbers first appear. */
function byNumber<Row>(): { add(number: number, row: Row, what: string): void; lists: Map<number, Row[]> } {
  const lists = new Map<number, Row[]>();
  return {
    lists,
    add(number, row, what) {
      const list = lists.get(number) ?? [];
      lists.set(number, list);
      list.push(row);
      // The game reads every row, so a list past the format's cap refuses the map at once.
      withinCap(list.length, MAX_LIST_ENTRIES, `${what} of group number ${number}`);
    },
  };
}

/**
 * Lays the script's `[misc_humannames]`, `[misc_humangraphics]` and `[misc_tradeagreement]` rows on
 * the groups of their numbers: a name on the people group, of which the first row per number counts
 * as in the game, every palette in file order, every trade on the buildings group in the order its
 * house reads. A row the typed form cannot hold is left out and counted as lost.
 */
export function liftGroupRows(context: GroupContext, script: GroupRows): void {
  const { names, registry, tally } = context;
  /** The group of `number` a row of `kind` lies on, or the reason no such group can be. */
  const groupOf = (kind: 'people' | 'buildings', number: number): GroupFound => {
    try {
      return { id: registry.group(kind, number) };
    } catch (error) {
      if (!(error instanceof Unstorable)) throw error;
      return { reason: error.reason === 'groupOfOtherKind' ? 'groupOfOtherKind' : 'valueOutOfRange' };
    }
  };

  const named = new Set<number>();
  for (const { humanId, stringId } of script.humanNames) {
    if (named.has(humanId)) {
      tally.dropped('repeatedRow');
      continue;
    }
    named.add(humanId);
    const name = textIdOf(stringId);
    const group = name === undefined ? undefined : groupOf('people', humanId);
    if (name === undefined || group === undefined || !('id' in group)) {
      tally.lost('valueOutOfRange');
      continue;
    }
    registry.amendGroup(group.id, (row) => (row.kind === 'people' ? { ...row, name } : row));
    context.texts(name);
  }

  const palettes = byNumber<string>();
  for (const { humanId, recipe } of script.humanPalettes) {
    // A recipe the format cannot name makes no group.
    if (ContentName.safeParse(recipe).success) palettes.add(humanId, recipe, 'the palettes');
    else tally.lost('valueOutOfRange');
  }
  for (const [humanId, recipes] of palettes.lists) {
    const group = groupOf('people', humanId);
    if ('id' in group) {
      registry.amendGroup(group.id, (row) => (row.kind === 'people' ? { ...row, palettes: recipes } : row));
    } else tally.lost(group.reason, recipes.length);
  }

  const trades = byNumber<Trade>();
  for (const { missionId, giveGood, giveAmount, takeGood, takeAmount } of script.tradeAgreements) {
    const give = names.good.typed(giveGood)?.slug;
    const take = names.good.typed(takeGood)?.slug;
    if (give === undefined || take === undefined) tally.lost('nameWithoutRecord');
    else if (!isAmount(giveAmount) || !isAmount(takeAmount)) tally.lost('valueOutOfRange');
    else
      trades.add(
        missionId,
        { give: { good: give, amount: giveAmount }, take: { good: take, amount: takeAmount } },
        'the trades',
      );
  }
  for (const [missionId, list] of trades.lists) {
    const group = groupOf('buildings', missionId);
    if ('id' in group) {
      registry.amendGroup(group.id, (held) => (held.kind === 'buildings' ? { ...held, trades: list } : held));
    } else tally.lost(group.reason, list.length);
  }
}
