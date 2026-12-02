import { formatMessage } from '../../../i18n/index.js';

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

/**
 * Write `template` into `node` with its `{params}` filled in and those named in `bold` set in bold, as
 * the status bar sets a reading's values apart from its words. The node is rebuilt only when its text
 * changes.
 */
export function writeRich(
  node: HTMLElement,
  template: string,
  params: Readonly<Record<string, string | number>>,
  bold: readonly string[],
): void {
  if (node.textContent === formatMessage(template, params)) return;
  const parts: Node[] = [];
  let at = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    const key = match[1] ?? '';
    parts.push(document.createTextNode(template.slice(at, match.index)));
    const value = Object.hasOwn(params, key) ? String(params[key]) : match[0];
    if (bold.includes(key)) {
      const strong = document.createElement('b');
      strong.textContent = value;
      parts.push(strong);
    } else parts.push(document.createTextNode(value));
    at = match.index + match[0].length;
  }
  parts.push(document.createTextNode(template.slice(at)));
  node.replaceChildren(...parts);
}
