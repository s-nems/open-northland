import { type Language, type SubMapId, textReadingOrder } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import type { CountForms, ScriptIndex, SentenceNames } from '@open-northland/editor/rules';
import { clipText, type RuleId, type TextId } from '@open-northland/map-format';

/** The most characters of a text a sentence quotes. An agent design value: the text's id beside it
 *  leads to the whole text. */
export const SENTENCE_TEXT_CHARS = 80;
const CLIPPED = '…';
const SPACES = /\s+/g;

const ENGLISH = new Intl.PluralRules('en');

/** The form of `forms` that `count` takes in English. */
export const englishPlural = (count: number, forms: CountForms): string =>
  ENGLISH.select(count) === 'one' ? forms.one : forms.many;

type Translations = { readonly [Code in Language]?: string | undefined };

/** `text` in `language`, else in the first language a reader of it falls back to. */
function read(text: Translations | undefined, language: Language): string | undefined {
  if (text === undefined) return undefined;
  for (const code of textReadingOrder(language)) {
    const written = text[code];
    if (written !== undefined) return written;
  }
  return undefined;
}

/** A text on one line, clipped to {@link SENTENCE_TEXT_CHARS}. */
function quotedText(text: string): string {
  const flat = text.replace(SPACES, ' ').trim();
  const clipped = clipText(flat, SENTENCE_TEXT_CHARS);
  return clipped === flat ? flat : `${clipped}${CLIPPED}`;
}

const byId = <Row extends { readonly id: string }>(rows: readonly Row[]): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

/**
 * What the sentences of `scope`'s rules name, as the agent writes it: a content name, a stance and a
 * sound as stored, a seat by its number alone, the map's things by their labels and its texts in the
 * map's main language. A rule's number is the one the author sees.
 */
export function agentNames(map: MapContent, scope: SubMapId | null, index: ScriptIndex): SentenceNames {
  const { script, texts, briefing } = scopeOf(map, scope);
  const { language, subMaps } = map.meta;
  const places = byId(script.places);
  const groups = byId(script.groups);
  const tributes = byId(script.tributes);
  const signals = byId(script.signals);
  const pages = byId(briefing.pages);
  const titles = byId(subMaps);
  const slotted = (found: { readonly label?: string | undefined; readonly slot: number } | undefined) =>
    found === undefined ? undefined : { label: found.label, number: found.slot };
  return {
    seatName: () => undefined,
    seatTribe: (seat) => script.seats.find((entry) => entry.seat === seat)?.tribe,
    content: (_kind, name) => name,
    building: (house, level) => (level === null ? house : `${house} at level ${level}`),
    stance: (stance) => stance,
    sound: () => undefined,
    place: (id) => places.get(id),
    group: (id) => groups.get(id),
    rule(id) {
      const found = index.rule(id as RuleId);
      return found === undefined ? undefined : { label: found.rule.label, number: found.run + 1 };
    },
    tribute: (id) => slotted(tributes.get(id)),
    signal: (id) => slotted(signals.get(id)),
    page: (id) => pages.get(id)?.label,
    subMap: (id) => read(titles.get(id)?.title, language),
    text(id) {
      const text = read(texts.texts[id as TextId], language);
      return text === undefined ? undefined : quotedText(text);
    },
  };
}
