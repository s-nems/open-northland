import { callbackClip, type HypertextBlock, type Language } from '@open-northland/data';
import type { ConvertedPage } from '@open-northland/editor/texts';

/** A paragraph of a converted page in one language: the block that holds it and its text. */
export interface ParagraphCell {
  readonly language: Language;
  /** The block's place among the page's blocks in that language. */
  readonly block: number;
  readonly text: string;
}

/** What a converted page holds between its paragraphs that the editor shows and does not edit. */
export type ConvertedMark = 'picture' | 'view' | 'voice';

/** A line of a converted page as its form shows it, top down. */
export type ConvertedRow =
  | {
      readonly kind: 'paragraph';
      /** The style of the first cell's paragraph. */
      readonly style: 'title' | 'body';
      /** The paragraph in the first shown language that holds it, then in the other one. */
      readonly cells: readonly [ParagraphCell] | readonly [ParagraphCell, ParagraphCell];
    }
  | { readonly kind: 'mark'; readonly mark: ConvertedMark };

/** A converted page as its form shows it in the shown languages. */
export interface ConvertedView {
  readonly rows: readonly ConvertedRow[];
  /** The shown languages the page holds no blocks in. */
  readonly absent: readonly Language[];
}

function markOf(block: HypertextBlock): ConvertedMark | null {
  if (block.kind === 'picture') return 'picture';
  if (block.kind === 'icons') return 'view';
  return block.kind === 'callback' && callbackClip(block.args) !== null ? 'voice' : null;
}

/**
 * The paragraphs of `page` in `required` and, beside each, the paragraph of the same place in `beside`,
 * with a mark where the first shown language the page holds sets a picture, a view of the map or a
 * recording. Two languages pair their paragraphs in order, since a translation may hold other blocks
 * between them; a paragraph only one of them holds stands alone.
 */
export function convertedView(
  page: ConvertedPage,
  required: Language,
  beside: Language | null,
): ConvertedView {
  const shown = [required, ...(beside === null ? [] : [beside])];
  const held = shown.filter((language) => page.converted[language] !== undefined);
  const [lead, other] = held;
  const rows: ConvertedRow[] = [];
  if (lead === undefined) return { rows, absent: shown };
  const cellsOf = (language: Language): ParagraphCell[] =>
    (page.converted[language] ?? []).flatMap((block, at) =>
      block.kind === 'text' ? [{ language, block: at, text: block.text }] : [],
    );
  const paired = other === undefined ? [] : cellsOf(other);
  const blocks = page.converted[lead] ?? [];
  let paragraphs = 0;
  for (const [at, block] of blocks.entries()) {
    if (block.kind === 'text') {
      const pair = paired[paragraphs++];
      const cell = { language: lead, block: at, text: block.text };
      rows.push({ kind: 'paragraph', style: block.style, cells: pair === undefined ? [cell] : [cell, pair] });
      continue;
    }
    const mark = markOf(block);
    if (mark !== null) rows.push({ kind: 'mark', mark });
  }
  for (const cell of paired.slice(paragraphs)) {
    const block = page.converted[cell.language]?.[cell.block];
    const style = block?.kind === 'text' ? block.style : 'body';
    rows.push({ kind: 'paragraph', style, cells: [cell] });
  }
  return { rows, absent: shown.filter((language) => !held.includes(language)) };
}
