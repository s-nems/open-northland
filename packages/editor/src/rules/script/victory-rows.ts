import { addsLastStanding, MAP_MULTIPLAYER_GOALS_MAX } from '@open-northland/data';
import { type Rule, type ScriptDocument, VICTORY_ROW_KINDS } from '@open-northland/map-format';
import type { Ending, EndingSetting } from './ending.js';

// A skirmish ends by its victory table (MAP-FORMAT.md "Script document" `victory`): its rows that count
// goods or people are the ending's, the rows that wait for a rule's verdict are the author's.

type VictoryRow = ScriptDocument['victory'][number];

/** The victory table rows a skirmish's ending owns: those that count goods or people. */
export const endsMatch = (row: VictoryRow): boolean => row.kind === 'goods' || row.kind === 'inhabitants';

/** The rows a skirmish's choice writes. A skirmish names nobody a time limit could make the winner. */
export function endingRows(setting: EndingSetting): VictoryRow[] {
  switch (setting.choice) {
    case 'goods':
      return [{ kind: 'goods', goods: setting.goods.map(({ good, amount }) => ({ good, amount })) }];
    case 'inhabitants':
    case 'soldiers':
      return setting.choice === 'soldiers'
        ? [{ kind: 'inhabitants', count: setting.amount, soldiers: true }]
        : [{ kind: 'inhabitants', count: setting.amount }];
    case 'eliminate':
    case 'ownRules':
      return [];
    case 'timeLimit':
      throw new Error('rules: a skirmish offers no time limit');
  }
}

/** The setting the ending rows of a skirmish hold for `choice`: one row of the choice's kind; null for
 *  no row or any other rows. */
export function rowsSetting(rows: readonly VictoryRow[], choice: Ending): EndingSetting | null {
  const [row, ...rest] = rows;
  if (row === undefined || rest.length > 0) return null;
  switch (choice) {
    case 'goods':
      return row.kind === 'goods' ? { choice, goods: row.goods } : null;
    case 'inhabitants':
    case 'soldiers':
      return row.kind === 'inhabitants' && (row.soldiers === true) === (choice === 'soldiers')
        ? { choice, amount: row.count }
        : null;
    case 'eliminate':
    case 'ownRules':
    case 'timeLimit':
      return null;
  }
}

/** Whether two victory table rows hold the same goal. */
function sameRow(a: VictoryRow, b: VictoryRow | undefined): boolean {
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

/** `victory` with its ending rows replaced by `rows`, where the first of them stood, else after the
 *  others; the same list when it holds them already. */
export function withRows(victory: readonly VictoryRow[], rows: readonly VictoryRow[]): readonly VictoryRow[] {
  const ending = victory.filter(endsMatch);
  if (ending.length === rows.length && rows.every((row, at) => sameRow(row, ending[at]))) return victory;
  const first = victory.findIndex(endsMatch);
  const others = victory.filter((row) => !endsMatch(row));
  const at = first < 0 ? others.length : victory.slice(0, first).filter((row) => !endsMatch(row)).length;
  const next = [...others.slice(0, at), ...rows, ...others.slice(at)];
  if (next.length > MAP_MULTIPLAYER_GOALS_MAX) {
    throw new RangeError(`rules: a victory table holds at most ${MAP_MULTIPLAYER_GOALS_MAX} rows`);
  }
  return next;
}

/** `script` with the victory table `victory`. */
export function withVictory(script: ScriptDocument, victory: readonly VictoryRow[]): ScriptDocument {
  return { ...script, victory: [...victory] };
}

/** The action that declares a player won, and the one that declares a player lost. */
const VERDICTS = { won: 'winMatch', lost: 'loseMatch' } as const;
export type Verdict = keyof typeof VERDICTS;

/** Whether `rule` declares a player won or lost, or only `verdict`: a rule that ends the game for a
 *  player. */
export function declaresVerdict(rule: Rule, verdict?: Verdict): boolean {
  const kinds: readonly string[] = verdict === undefined ? Object.values(VERDICTS) : [VERDICTS[verdict]];
  return rule.actions.some((line) => kinds.includes(line.kind));
}

/** Whether a match on a map listed for multiplayer ends with the game's last-one-standing rule, as the game reads
 *  the script: no rule it plays declares a player won or lost, and no victory table row counts goods
 *  or people. */
export function endsByLastStanding(script: ScriptDocument): boolean {
  const declares = (verdict: Verdict): boolean =>
    script.folders.some((folder) =>
      folder.rules.some((rule) => rule.skip !== true && declaresVerdict(rule, verdict)),
    );
  const rows = script.victory.map((row) => ({ kind: VICTORY_ROW_KINDS[row.kind] }));
  return addsLastStanding(rows, { won: declares('won'), failed: declares('lost') });
}
