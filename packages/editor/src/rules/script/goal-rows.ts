import { addsLastStanding, MAP_MULTIPLAYER_GOALS_MAX } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import type { Ending, EndingSetting } from './ending.js';

// A skirmish ends by its goal table (MAP-FORMAT.md "Script document" `goals`): its rows that count goods
// or people are the ending's, the rows that wait for a rule's verdict are the author's.

type MatchGoal = NonNullable<ScriptDocument['goals']>[number];

/** The goal table rows a skirmish's ending owns: those that count goods or people. */
export const endsMatch = (goal: MatchGoal): boolean => goal.kind === 'goods' || goal.kind === 'inhabitants';

/** The rows a skirmish's choice writes. A skirmish names nobody a time limit could make the winner. */
export function endingRows(setting: EndingSetting): MatchGoal[] {
  switch (setting.choice) {
    case 'goods':
      return [{ kind: 'goods', goods: [{ good: setting.good, amount: setting.amount }] }];
    case 'inhabitants':
    case 'soldiers':
      return [{ kind: 'inhabitants', count: setting.amount, soldiers: setting.choice === 'soldiers' }];
    case 'eliminate':
    case 'ownRules':
      return [];
    case 'timeLimit':
      throw new Error('rules: a skirmish offers no time limit');
  }
}

/** The setting the ending rows of a skirmish hold for `choice`: one row of the choice's kind; null for
 *  no row or any other rows. */
export function rowsSetting(rows: readonly MatchGoal[], choice: Ending): EndingSetting | null {
  const [row, ...rest] = rows;
  if (row === undefined || rest.length > 0) return null;
  switch (choice) {
    case 'goods': {
      const [good, ...others] = row.kind === 'goods' ? row.goods : [];
      return good === undefined || others.length > 0 ? null : { choice, ...good };
    }
    case 'inhabitants':
    case 'soldiers':
      return row.kind === 'inhabitants' && row.soldiers === (choice === 'soldiers')
        ? { choice, amount: row.count }
        : null;
    case 'eliminate':
    case 'ownRules':
    case 'timeLimit':
      return null;
  }
}

/** Whether two goal table rows hold the same goal. */
function sameRow(a: MatchGoal, b: MatchGoal | undefined): boolean {
  if (a.kind === 'goods' && b?.kind === 'goods') {
    return (
      a.goods.length === b.goods.length &&
      a.goods.every(({ good, amount }, at) => {
        const other = b.goods[at];
        return other?.good === good && other.amount === amount;
      })
    );
  }
  if (a.kind === 'inhabitants' && b?.kind === 'inhabitants')
    return a.count === b.count && a.soldiers === b.soldiers;
  return a.kind === b?.kind;
}

/** `goals` with its ending rows replaced by `rows`, where the first of them stood, else after the
 *  others; the same list when it holds them already. */
export function withRows(goals: readonly MatchGoal[], rows: readonly MatchGoal[]): readonly MatchGoal[] {
  const ending = goals.filter(endsMatch);
  if (ending.length === rows.length && rows.every((row, at) => sameRow(row, ending[at]))) return goals;
  const first = goals.findIndex(endsMatch);
  const others = goals.filter((goal) => !endsMatch(goal));
  const at = first < 0 ? others.length : goals.slice(0, first).filter((goal) => !endsMatch(goal)).length;
  const next = [...others.slice(0, at), ...rows, ...others.slice(at)];
  if (next.length > MAP_MULTIPLAYER_GOALS_MAX) {
    throw new RangeError(`rules: a goal table holds at most ${MAP_MULTIPLAYER_GOALS_MAX} rows`);
  }
  return next;
}

/** `script` with the goal table `goals`, left out while it holds no row. */
export function withGoals(script: ScriptDocument, goals: readonly MatchGoal[]): ScriptDocument {
  const { goals: _, ...rest } = script;
  return goals.length === 0 ? rest : { ...rest, goals: [...goals] };
}

/** Whether a match on a map with a lobby ends with the game's last-one-standing rule, as the game reads
 *  the script: no rule it plays declares a player won or lost, and no goal table row counts goods or
 *  people. */
export function endsByLastStanding(script: ScriptDocument): boolean {
  const declares = (op: 'MissionWon' | 'MissionFailed'): boolean =>
    script.folders.some((folder) =>
      folder.rules.some((rule) => rule.skip !== true && rule.actions.some((line) => line.op === op)),
    );
  return addsLastStanding(script.goals ?? [], {
    won: declares('MissionWon'),
    failed: declares('MissionFailed'),
  });
}
