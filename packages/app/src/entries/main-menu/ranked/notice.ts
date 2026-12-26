import type { ApiResult } from '@open-northland/client-shell/api/client';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';

interface NoticeAction {
  readonly label: string;
  readonly run: () => void;
}

/** What stands in place of a list or a page that has nothing to show. */
export function notice(title: string, hint = '', action?: NoticeAction): HTMLElement {
  const box = node('div', 'ranking-notice');
  box.setAttribute('role', 'status');
  box.append(node('p', 'ranking-notice__title', title));
  if (hint !== '') box.append(node('p', 'network-menu__muted', hint));
  if (action !== undefined) {
    const button = node('button', 'main-menu__ghost', action.label);
    button.type = 'button';
    button.addEventListener('click', action.run);
    box.append(button);
  }
  return box;
}

/** {@link notice} under the game's shield, where a whole panel is empty. */
export function emptyPanel(title: string, hint = ''): HTMLElement {
  const box = notice(title, hint);
  box.classList.add('has-shield');
  return box;
}

export type Failure = Extract<ApiResult<unknown>, { readonly ok: false }>['error'];

/** `missing` words an address that leads nowhere, which no retry changes. */
export function failureNotice(error: Failure, retry: () => void, missing?: string): HTMLElement {
  const copy = messages().ranking.failures;
  if (error.error === 'notFound' && missing !== undefined) return notice(missing);
  const again = { label: copy.retry, run: retry };
  return error.error === 'unreachable'
    ? notice(copy.unreachable, copy.unreachableHint, again)
    : notice(copy.failed, copy.failedHint, again);
}

export function waiting(): HTMLElement {
  const box = node('div', 'ranking-notice ranking-notice--waiting');
  box.setAttribute('role', 'status');
  box.setAttribute('aria-label', messages().saveList.loading);
  box.append(node('span', 'ranking-spinner'));
  return box;
}
