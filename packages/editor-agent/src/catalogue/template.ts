import type { PeopleIndex } from '@open-northland/data';
import type {
  RuleVocabulary,
  Sentence,
  SentenceContext,
  SentenceNames,
  SentencePart,
} from '@open-northland/editor/rules';
import { agentVocabulary } from '../script/index.js';

/** The count the English singular form is read for. */
const ONE = 1;

/** Names for a sentence of a line nobody filled: nothing of a map, content by its name. */
const NO_MAP: Omit<SentenceNames, 'people'> = {
  seatName: () => undefined,
  seatTribe: () => undefined,
  content: (_kind, name) => name,
  stance: (stance) => stance,
  sound: () => undefined,
  recording: () => undefined,
  film: () => undefined,
  music: (piece) => piece,
  chestType: (contents) => contents,
  clothing: (recipes) => recipes.join(', '),
  place: () => undefined,
  group: () => undefined,
  rule: () => undefined,
  tribute: () => undefined,
  button: () => undefined,
  question: () => undefined,
  signal: () => undefined,
  counter: () => undefined,
  page: () => undefined,
  subMap: () => undefined,
  text: () => undefined,
};

/** The context a catalogue template is rendered in: the English words, no map, and the content's
 *  `people`, which say the job a line's figure is played as. */
export function templateContext(
  vocabulary: RuleVocabulary,
  checkSeconds: number,
  people: PeopleIndex,
): SentenceContext {
  return {
    vocabulary: agentVocabulary(vocabulary),
    names: { ...NO_MAP, people },
    plural: (count, forms) => (count === ONE ? forms.one : forms.many),
    checkSeconds,
  };
}

/**
 * `sentence` as a template: a slot of one of `fields` reads `{field}`, any other slot its text, and an
 * optional part reads in brackets, shown or not. A field written `name.n` reads as `{name}`.
 */
export function templateText(sentence: Sentence, fields: ReadonlySet<string>): string {
  return sentence.map((part) => partText(part, fields)).join('');
}

function partText(part: SentencePart, fields: ReadonlySet<string>): string {
  switch (part.kind) {
    case 'text':
      return part.text;
    case 'slot': {
      const [field = part.field] = part.field.split('.');
      return fields.has(field) || part.text === null ? `{${field}}` : part.text;
    }
    case 'optional':
      return `[${templateText(part.parts, fields)}]`;
    case 'line':
      return templateText(part.parts, fields);
  }
}

/** The fields `sentence` shows inside optional parts. */
export function optionalFields(sentence: Sentence): ReadonlySet<string> {
  const found = new Set<string>();
  for (const part of sentence) {
    if (part.kind === 'optional') found.add(part.field);
    if (part.kind === 'line') for (const field of optionalFields(part.parts)) found.add(field);
  }
  return found;
}
