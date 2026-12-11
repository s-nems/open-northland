import type { OptionalPart, Sentence, SentencePart } from '@open-northland/editor/rules';

export type SlotPart = Extract<SentencePart, { readonly kind: 'slot' }>;

/** How a sentence draws its slots, each with the shown optional part it stands in, if any, and the
 *  optional parts it leaves out; without `hidden` it draws none of them. */
export interface PartViews {
  slot(part: SlotPart, within: OptionalPart | null): Node;
  hidden?(part: OptionalPart): Node;
}

/**
 * The nodes of `sentence`: its words as text, a shown optional part and a line as their own pieces, each
 * slot as `views` draws it; then the optional parts it leaves out, so a part left out never stands
 * between the words around it.
 */
export function sentenceNodes(sentence: Sentence, views: PartViews): Node[] {
  const inline: Node[] = [];
  const left: Node[] = [];
  const walk = (parts: Sentence, within: OptionalPart | null): void => {
    for (const part of parts) {
      switch (part.kind) {
        case 'text':
          inline.push(document.createTextNode(part.text));
          break;
        case 'slot':
          inline.push(views.slot(part, within));
          break;
        case 'optional':
          if (part.shown) walk(part.parts, part);
          else if (views.hidden !== undefined) left.push(document.createTextNode(' '), views.hidden(part));
          break;
        case 'line':
          walk(part.parts, within);
          break;
      }
    }
  };
  walk(sentence, null);
  return [...inline, ...left];
}

/** The optional parts `sentence` leaves out, in its order. */
export function leftOutParts(sentence: Sentence): OptionalPart[] {
  return sentence.flatMap((part): OptionalPart[] => {
    if (part.kind === 'optional') return part.shown ? leftOutParts(part.parts) : [part];
    return part.kind === 'line' ? leftOutParts(part.parts) : [];
  });
}

/** The punctuation around an optional part's words, the Chinese and quoting marks among it. */
const PART_MARKS = /[,:;()（）：，、„”“"«»「」]/gu;
const SPACES = /\s+/gu;
/** The full stop that makes a number ordinal, as „co {step}. znacznik” writes it after its slot. */
const ORDINAL_MARK = /^\./u;

/** An optional part's own words, without its slots and punctuation: „plemię” of „[, plemię: {tribe}]”,
 *  „co znacznik” of „[, co {step}. znacznik]”. */
export function optionalLabel(part: OptionalPart): string {
  const words = part.parts.map((inner, at) => {
    if (inner.kind !== 'text') return ' ';
    return part.parts[at - 1]?.kind === 'slot' ? inner.text.replace(ORDINAL_MARK, '') : inner.text;
  });
  return words.join('').replace(PART_MARKS, ' ').replace(SPACES, ' ').trim();
}
