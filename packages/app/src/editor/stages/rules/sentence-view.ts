import type { Sentence, SentencePart } from '@open-northland/editor/rules';

export type SlotPart = Extract<SentencePart, { readonly kind: 'slot' }>;
export type OptionalPart = Extract<SentencePart, { readonly kind: 'optional' }>;

/** How a sentence draws its slots, each with the shown optional part it stands in, if any, and the
 *  optional parts it leaves out. */
export interface PartViews {
  slot(part: SlotPart, within: OptionalPart | null): Node;
  hidden(part: OptionalPart): Node;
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
          else left.push(document.createTextNode(' '), views.hidden(part));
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

/** The punctuation around an optional part's words, the Chinese and quoting marks among it. */
const PART_MARKS = /[,:;()（）：，、„”“"«»「」]/gu;
const SPACES = /\s+/gu;

/** An optional part's own words, without its slots and punctuation: „plemię” of „[, plemię: {tribe}]”. */
export function optionalLabel(part: OptionalPart): string {
  const words = part.parts.map((inner) => (inner.kind === 'text' ? inner.text : ' ')).join('');
  return words.replace(PART_MARKS, ' ').replace(SPACES, ' ').trim();
}
