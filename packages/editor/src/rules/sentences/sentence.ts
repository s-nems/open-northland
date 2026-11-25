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

/** The sentence as plain text: an unfilled slot reads `gap`, a hidden part nothing. */
export function sentenceText(sentence: Sentence, gap = '…'): string {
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
