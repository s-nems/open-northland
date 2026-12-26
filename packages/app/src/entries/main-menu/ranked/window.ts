import { messages } from '@open-northland/i18n';
import { holdsText, node } from '../dom.js';
import type { RankingContext, RankingPage, RankingPlace } from './context.js';
import { matchPage } from './matches/page.js';
import { profilePage } from './profile/page.js';
import './ranking.css';
import { tablePage } from './table/page.js';

/** A page left for another, as it was left. */
interface Visit {
  readonly page: RankingPage;
  /** How far the window was scrolled, and the page's own scroller. */
  scrolled: readonly [window: number, page: number];
  focused: HTMLElement | null;
}

export interface RankingWindow {
  close(): void;
}

let windows = 0;

/**
 * The ranking as a screen over whatever opened it: the menu or a room, whose seat stays taken. A page
 * opened from another stands over it, and the way back finds it as it was. It opens on the last of `places`,
 * as if each were opened from the one before.
 */
export function openRankingWindow(
  parent: HTMLElement,
  places: readonly RankingPlace[],
  outside: Omit<RankingContext, 'go' | 'closed'>,
): RankingWindow {
  const closed = new AbortController();
  const context: RankingContext = { ...outside, closed: closed.signal, go: (next) => go(next) };
  const visits: Visit[] = [];
  const prior = document.activeElement;

  const dialog = node('dialog', 'ranking-window');
  const root = node('div', 'main-menu__screen network-menu ranking');
  const head = node('header', 'main-menu__screen-head');
  const back = node('button', 'main-menu__back');
  back.type = 'button';
  back.addEventListener('click', () => goBack());
  const title = node('h1', 'main-menu__screen-title');
  title.id = `ranking-title-${++windows}`;
  title.tabIndex = -1;
  dialog.append(root);
  dialog.setAttribute('aria-labelledby', title.id);

  const pageAt = (next: RankingPlace): RankingPage => {
    switch (next.kind) {
      case 'table':
        return tablePage(context);
      case 'profile':
        return profilePage(context, next.account, next.season);
      case 'match':
        return matchPage(context, next.id, next.known);
    }
  };
  const show = (visit: Visit): void => {
    const { heading, tools, element } = visit.page;
    back.textContent = `← ${visits.at(-2)?.page.name() ?? messages().account.back}`;
    title.replaceChildren(heading);
    head.replaceChildren(back, title, ...(tools === undefined ? [] : [tools]));
    root.replaceChildren(head, element);
  };
  function go(next: RankingPlace): void {
    const from = visits.at(-1);
    if (from !== undefined) {
      const { activeElement } = document;
      from.scrolled = [root.scrollTop, from.page.scroller().scrollTop];
      from.focused =
        activeElement instanceof HTMLElement && dialog.contains(activeElement) ? activeElement : null;
    }
    const visit: Visit = { page: pageAt(next), scrolled: [0, 0], focused: null };
    visits.push(visit);
    show(visit);
    root.scrollTop = 0;
    title.focus({ preventScroll: true });
  }
  function goBack(): void {
    const left = visits.length > 1 ? visits.pop() : undefined;
    const visit = visits.at(-1);
    if (left === undefined || visit === undefined) {
      dialog.close();
      return;
    }
    left.page.dispose?.();
    show(visit);
    [root.scrollTop, visit.page.scroller().scrollTop] = visit.scrolled;
    (visit.focused ?? title).focus({ preventScroll: true });
  }

  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    // Taken here whole: left to the browser it would close the window from any page of it.
    event.preventDefault();
    const field = event.target;
    if (field instanceof HTMLInputElement && holdsText(field)) {
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    } else goBack();
  });
  // A way back the browser asks for without a key, such as a gamepad's.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    goBack();
  });
  dialog.addEventListener('close', () => {
    if (closed.signal.aborted) return;
    closed.abort();
    for (const { page } of visits) page.dispose?.();
    dialog.remove();
    if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
  });

  parent.append(dialog);
  dialog.showModal();
  for (const place of places) go(place);
  return { close: () => dialog.close() };
}
