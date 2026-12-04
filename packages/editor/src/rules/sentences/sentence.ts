import { parseTemplate } from './template.js';

/** A piece of a rendered sentence. A slot holds its field's text, or null while the field is unfilled;
 *  an optional part is kept while hidden so the editor can offer it; a line part is one condition or
 *  action inside a rule's sentence. */
export type SentencePart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'slot'; readonly field: string; readonly text: string | null }
  | {
      readonly kind: 'optional';
      readonly field: string;
      readonly shown: boolean;
      readonly parts: readonly SentencePart[];
    }
  | {
      readonly kind: 'line';
      readonly list: 'conditions' | 'actions';
      readonly index: number;
      readonly parts: readonly SentencePart[];
    };

export type Sentence = readonly SentencePart[];

export type OptionalPart = Extract<SentencePart, { readonly kind: 'optional' }>;

/** A slot left unfilled, and the shown optional part it stands in. */
export interface UnfilledSlot {
  readonly field: string;
  readonly within: OptionalPart | null;
}

/** What an unfilled slot reads. */
export const GAP = '…';

/** The sentence as plain text: an unfilled slot reads `gap`, a hidden part nothing. */
export function sentenceText(sentence: Sentence, gap = GAP): string {
  return sentence.map((part) => partText(part, gap)).join('');
}

function partText(part: SentencePart, gap: string): string {
  switch (part.kind) {
    case 'text':
      return part.text;
    case 'slot':
      return part.text ?? gap;
    case 'optional':
      return part.shown ? sentenceText(part.parts, gap) : '';
    case 'line':
      return sentenceText(part.parts, gap);
  }
}

/** The fields of the slots `parts` holds, in order, the slots of an optional part left out among them. */
export function slotFields(parts: readonly SentencePart[]): string[] {
  const fieldsOf = (part: SentencePart): string[] => {
    switch (part.kind) {
      case 'text':
        return [];
      case 'slot':
        return [part.field];
      case 'optional':
      case 'line':
        return slotFields(part.parts);
    }
  };
  return parts.flatMap(fieldsOf);
}

/** The slots `parts` shows unfilled, in order, each with the optional part it stands in. */
export function unfilledSlots(
  parts: readonly SentencePart[],
  within: OptionalPart | null = null,
): UnfilledSlot[] {
  const fieldsOf = (part: SentencePart): UnfilledSlot[] => {
    switch (part.kind) {
      case 'text':
        return [];
      case 'slot':
        return part.text === null ? [{ field: part.field, within }] : [];
      case 'optional':
        return part.shown ? unfilledSlots(part.parts, part) : [];
      case 'line':
        return unfilledSlots(part.parts, within);
    }
  };
  return parts.flatMap(fieldsOf);
}

/** `template` with its `{name}` placeholders replaced by sentences. */
export function compose(template: string, parts: Readonly<Record<string, Sentence>>): Sentence {
  return parseTemplate(template).flatMap((token): readonly SentencePart[] => {
    if (token.kind === 'text') return [{ kind: 'text', text: token.text }];
    const part = parts[token.name];
    if (part === undefined || token.kind === 'optional') throw new Error(`"${template}" names ${token.name}`);
    return part;
  });
}
