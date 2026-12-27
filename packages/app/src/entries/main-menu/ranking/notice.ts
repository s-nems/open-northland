import type { ApiResult } from '@open-northland/client-shell/api/client';
import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { node, textButton } from '../dom.js';

interface Notice {
  readonly title: string;
  readonly hint?: string;
  /** Below the words: a way on. */
  readonly action?: HTMLButtonElement;
  /** Under the mark of ranked games, where a whole list is empty. */
  readonly marked?: boolean;
}

/** What stands in place of a list or a panel that has nothing to show. */
export function notice({ title, hint = '', action, marked = false }: Notice): HTMLElement {
  const box = node('div', 'ranking-notice');
  box.setAttribute('role', 'status');
  if (marked) box.innerHTML = GLYPH.swords;
  box.append(node('h2', '', title));
  if (hint !== '') box.append(node('p', 'network-muted', hint));
  if (action !== undefined) box.append(action);
  return box;
}

export type Failure = Extract<ApiResult<unknown>, { readonly ok: false }>['error'];

/** `missing` words an address that leads nowhere, which no retry changes. */
export function failureNotice(error: Failure, retry: () => void, missing?: string): HTMLElement {
  const copy = messages().ranking.failures;
  if (error.error === 'notFound' && missing !== undefined) return notice({ title: missing });
  return notice({
    title: error.error === 'unreachable' ? copy.unreachable : copy.failed,
    action: textButton('main-menu__ghost', copy.retry, retry),
  });
}

export function waiting(): HTMLElement {
  const box = node('div', 'ranking-notice is-waiting');
  box.setAttribute('role', 'status');
  box.setAttribute('aria-label', messages().saveList.loading);
  box.append(node('span', 'ranking-spinner'));
  return box;
}
