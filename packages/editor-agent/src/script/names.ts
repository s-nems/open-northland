import type { PeopleIndex, SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import {
  type CountForms,
  countersInReach,
  type ScriptIndex,
  type SentenceNames,
} from '@open-northland/editor/rules';
import { idNumber, type RuleId, type TextId } from '@open-northland/map-format';
import { oneLine, readText } from '../words/index.js';
import { fileName } from './files.js';

/** The most characters of a text a sentence quotes. An agent design value: the text's id beside it
 *  leads to the whole text. */
export const SENTENCE_TEXT_CHARS = 80;

const ENGLISH = new Intl.PluralRules('en');

/** The form of `forms` that `count` takes in English. */
export const englishPlural = (count: number, forms: CountForms): string =>
  ENGLISH.select(count) === 'one' ? forms.one : forms.many;

const byId = <Row extends { readonly id: string }>(rows: readonly Row[]): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

/**
 * What the sentences of `scope`'s rules name, as the agent writes it: a content name, a stance and a
 * sound as stored, a seat by its number alone, the map's things by their labels and its texts in the
 * map's main language, a text without it marked by the language it is read in, a recording and a film
 * by the label of its file, else its kind and place among the map's files. A rule without a label
 * reads as its id: its run number is in no JSON. A figure reads as the job `people` plays it as.
 */
export function agentNames(
  map: MapContent,
  scope: SubMapId | null,
  index: ScriptIndex,
  people: PeopleIndex,
): SentenceNames {
  const { script, texts, briefing } = scopeOf(map, scope);
  const { language, subMaps } = map.meta;
  const places = byId(script.places);
  const groups = byId(script.groups);
  const tributes = byId(script.tributes);
  const buttons = byId(script.buttons ?? []);
  const questions = byId(script.questions ?? []);
  const signals = byId(script.signals);
  const counters = byId(countersInReach(script, map.main.script));
  const pages = byId(briefing.pages);
  const titles = byId(subMaps);
  const slotted = (found: { readonly id: string; readonly label?: string | undefined } | undefined) =>
    found === undefined ? undefined : { label: found.label, number: idNumber(found.id) };
  /** Text `id` on one line, marked with its language where it is not the map's main one. */
  const lineText = (id: string): string | undefined => {
    const text = readText(texts.texts[id as TextId], language);
    if (text === undefined) return undefined;
    const words = oneLine(text.words, SENTENCE_TEXT_CHARS);
    return text.language === language ? words : `[${text.language}] ${words}`;
  };
  return {
    seatName: () => undefined,
    seatTribe: (seat) => script.seats.find((entry) => entry.seat === seat)?.tribe,
    content: (_kind, name) => name,
    stance: (stance) => stance,
    sound: () => undefined,
    recording: (id) => fileName(map.meta.assets, id),
    film: (id) => fileName(map.meta.assets, id),
    music: (piece) => piece,
    chestType: (contents) => contents,
    clothing: (recipes) => recipes.join(', '),
    people,
    place: (id) => places.get(id),
    group: (id) => groups.get(id),
    rule(id) {
      const found = index.rule(id as RuleId);
      const label = found?.rule.label;
      return found === undefined || label === undefined ? undefined : { label, number: found.run + 1 };
    },
    tribute: (id) => slotted(tributes.get(id)),
    button: (id) => slotted(buttons.get(id)),
    question(id) {
      const found = questions.get(id);
      const numbered = slotted(found);
      if (found === undefined || numbered === undefined) return undefined;
      return { ...numbered, answers: found.answers.map((answer) => lineText(answer.text)) };
    },
    signal: (id) => slotted(signals.get(id)),
    counter: (id) => slotted(counters.get(id)),
    page: (id) => pages.get(id)?.label,
    subMap: (id) => readText(titles.get(id)?.title, language)?.words,
    text: lineText,
  };
}
