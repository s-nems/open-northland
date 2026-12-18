import { escapeHtml } from './dom.js';

/**
 * A map's longer text as markup: `**words**` read bold and `*words*` in italics, each within one line;
 * everything else is the author's own characters, escaped. Line breaks stay in the text for the
 * element to keep (`white-space: pre-line`).
 */
export function markedTextMarkup(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}
