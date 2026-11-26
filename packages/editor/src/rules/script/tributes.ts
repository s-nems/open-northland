import { type Language, MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import type {
  RuleId,
  ScriptDocument,
  Seat,
  StringsDocument,
  TributeId,
} from '@open-northland/data/map-format';
import type { IdRefusal } from '../../model/index.js';
import { writtenText } from '../../texts/records.js';
import { ruleStep, type TextScriptEdit } from './edit.js';
import { addLine } from './lines.js';
import { addRule, type RulePlace, setRule } from './rules.js';

/** A good a tribute asks for, and how many of it. */
interface TributeGood {
  readonly good: string;
  readonly amount: number;
}

/**
 * What a tribute's opening rule writes: who pays it, the seat whose row of the payer's diplomacy window
 * lists it (that seat gets nothing), its description in the map's language and the goods it asks for.
 */
export interface TributeOpening {
  readonly tribute: TributeId;
  readonly payer: Seat;
  readonly receiver: Seat;
  readonly text: string;
  readonly goods: readonly TributeGood[];
}

/**
 * The script with a new rule at `place` named `label`, on at the start and without a condition, that
 * opens tribute `opening.tribute` and asks for its goods (RULES.md section 4): one `CreateTribute`, then
 * one `AddTributeGoods` per good, so the tribute is never open with nothing asked, which the game counts
 * as paid. The description is a new text of `strings` in `language`; a blank one leaves the line's text
 * unfilled. Refused, the documents as they were, once the rule or text ids ran out. Throws for more
 * goods than a tribute asks for, a good twice, and a tribute the script lacks.
 */
export function addTributeOpening(
  script: ScriptDocument,
  strings: StringsDocument,
  language: Language,
  opening: TributeOpening,
  place: RulePlace,
  label: string | undefined,
): TextScriptEdit & { readonly rule: RuleId | null; readonly refused: IdRefusal | null } {
  const { tribute, goods } = opening;
  if (!script.tributes.some((each) => each.id === tribute))
    throw new Error(`rules: the script has no tribute ${tribute}`);
  if (goods.length > MISSION_TRIBUTE_GOODS)
    throw new RangeError(`rules: a tribute asks for at most ${MISSION_TRIBUTE_GOODS} goods`);
  if (new Set(goods.map((each) => each.good)).size < goods.length)
    throw new RangeError('rules: a tribute asks for each good once');
  const added = addRule(script, place);
  const written = writtenText(strings, undefined, language, opening.text);
  const refused = added.refused ?? written.refused;
  if (added.rule === null || refused !== null) {
    const step = ruleStep('openTribute');
    return {
      base: script,
      script,
      step,
      parts: added.parts,
      baseStrings: strings,
      records: new Map(),
      rule: null,
      refused,
    };
  }
  let next = setRule(added.script, added.rule, { setting: 'label', value: label }).script;
  const open = {
    op: 'CreateTribute',
    tribute,
    player: opening.payer,
    otherPlayer: opening.receiver,
    text: written.id ?? null,
  } as const;
  next = addLine(next, added.rule, { list: 'actions', line: open }).script;
  for (const { good, amount } of goods) {
    const asked = { op: 'AddTributeGoods', tribute, good, amount } as const;
    next = addLine(next, added.rule, { list: 'actions', line: asked }).script;
  }
  return {
    base: script,
    script: next,
    step: ruleStep('openTribute'),
    parts: added.parts,
    baseStrings: strings,
    records: written.records,
    rule: added.rule,
    refused: null,
  };
}
