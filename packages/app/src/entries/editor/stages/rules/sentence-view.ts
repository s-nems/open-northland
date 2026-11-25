import type { Sentence, SentencePart } from '@open-northland/editor/rules';

export type SlotPart = Extract<SentencePart, { readonly kind: 'slot' }>;
export type OptionalPart = Extract<SentencePart, { readonly kind: 'optional' }>;

/** How a sentence draws its slots, each with the shown optional part it stands in, if any, and the
 *  optional parts it leaves out. */
export interface PartViews {
  slot(part: SlotPart, within: OptionalPart | null): Node;
  hidden(part: OptionalPart): Node;
}

/** The nodes of `sentence`: its words as text, a shown optional part and a line as their own pieces,
 *  every slot and every optional part left out as `views` draws them. */
export function sentenceNodes(
  sentence: Sentence,
  views: PartViews,
  within: OptionalPart | null = null,
): Node[] {
  const nodesOf = (part: SentencePart): Node[] => {
    switch (part.kind) {
      case 'text':
        return [document.createTextNode(part.text)];
      case 'slot':
        return [views.slot(part, within)];
      case 'optional':
        return part.shown ? sentenceNodes(part.parts, views, part) : [views.hidden(part)];
      case 'line':
        return sentenceNodes(part.parts, views, within);
    }
  };
  return sentence.flatMap(nodesOf);
}

/** The punctuation around an optional part's words, the Chinese and quoting marks among it. */
const PART_MARKS = /[,:;()（）：，、„”“"«»「」]/gu;
const SPACES = /\s+/gu;

/** An optional part's own words, without its slots and punctuation: „plemię” of „[, plemię: {tribe}]”. */
export function optionalLabel(part: OptionalPart): string {
  const words = part.parts.map((inner) => (inner.kind === 'text' ? inner.text : ' ')).join('');
  return words.replace(PART_MARKS, ' ').replace(SPACES, ' ').trim();
}
