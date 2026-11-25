import type { MapScript } from '@open-northland/data';
import { ContentName, type RawSection, TextId } from '@open-northland/data/map-format';
import type { ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type LiftTally, Unstorable } from './report.js';
import { isAmount } from './values.js';

export interface GroupContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  /** Called with every text id a group's name is. */
  readonly texts: (id: TextId) => void;
}

type GroupRows = Pick<MapScript, 'humanNames' | 'humanPalettes' | 'tradeAgreements'>;

/**
 * Lays the script's `[misc_humannames]`, `[misc_humangraphics]` and `[misc_tradeagreement]` rows on
 * the groups of their numbers: a name on the people group, of which the first row per number counts
 * as in the game, every palette in file order, every trade on the buildings group. Returns the trade
 * rows the typed form cannot hold, with their numbers as decimal tokens in the source's order.
 */
export function liftGroupRows(context: GroupContext, script: GroupRows): RawSection[] {
  const { names, registry, tally } = context;
  const named = new Set<number>();
  for (const { humanId, stringId } of script.humanNames) {
    if (named.has(humanId)) {
      tally.dropped('repeatedRow');
      continue;
    }
    named.add(humanId);
    const name = TextId.safeParse(`t${stringId}`).data;
    const group = name === undefined ? undefined : peopleGroup(registry, humanId);
    if (name === undefined || group === undefined) {
      tally.dropped('groupRowOutOfRange');
      continue;
    }
    registry.amendGroup(group, (row) => (row.kind === 'people' ? { ...row, name } : row));
    context.texts(name);
  }
  for (const { humanId, recipe } of script.humanPalettes) {
    const group = peopleGroup(registry, humanId);
    if (group === undefined || !ContentName.safeParse(recipe).success) {
      tally.dropped('groupRowOutOfRange');
      continue;
    }
    registry.amendGroup(group, (row) =>
      row.kind === 'people' ? { ...row, palettes: [...(row.palettes ?? []), recipe] } : row,
    );
  }
  const unparsed: RawSection[] = [];
  for (const trade of script.tradeAgreements) {
    const give = names.good.typed(trade.giveGood)?.slug;
    const take = names.good.typed(trade.takeGood)?.slug;
    const amounts = isAmount(trade.giveAmount) && isAmount(trade.takeAmount);
    const group =
      give === undefined || take === undefined || !amounts
        ? undefined
        : buildingsGroup(registry, trade.missionId);
    if (give === undefined || take === undefined || group === undefined) {
      const { missionId, giveGood, giveAmount, takeGood, takeAmount } = trade;
      unparsed.push({
        section: 'misc_tradeagreement',
        key: 'tradeagreement',
        values: [missionId, giveGood, giveAmount, takeGood, takeAmount].map(String),
      });
      tally.unparsed(give === undefined || take === undefined ? 'nameWithoutRecord' : 'valueOutOfRange');
      continue;
    }
    const row = { give, giveAmount: trade.giveAmount, take, takeAmount: trade.takeAmount };
    registry.amendGroup(group, (held) =>
      held.kind === 'buildings' ? { ...held, trades: [...(held.trades ?? []), row] } : held,
    );
  }
  return unparsed;
}

/** The people group of `number`, or undefined for a number no group has. */
function peopleGroup(registry: ScriptRegistry, number: number) {
  return groupOrNone(() => registry.group('people', number));
}

/** The buildings group of `number`, or undefined for a number no group has or an animals group holds. */
function buildingsGroup(registry: ScriptRegistry, number: number) {
  return groupOrNone(() => registry.group('buildings', number));
}

function groupOrNone<Id>(make: () => Id): Id | undefined {
  try {
    return make();
  } catch (error) {
    if (error instanceof Unstorable) return undefined;
    throw error;
  }
}
