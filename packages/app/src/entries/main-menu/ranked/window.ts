import { messages } from '@open-northland/i18n';
import { FIELD_KEYS_ATTRIBUTE } from '@open-northland/ui/hotkeys';
import { holdsText, node } from '../dom.js';
import { menuSettings } from '../settings/state.js';
import type { RankingContext, RankingPage, RankingPlace } from './context.js';
import { matchPage } from './matches/page.js';
import { profilePage } from './profile/page.js';
import './ranking.css';
import { tablePage } from './table/page.js';

/** A page left for another, as it was left. */
interface Visit {
  readonly page: RankingPage;
  scrollTop: number;
  focused: HTMLElement | null;
}

export interface RankingWindow {
  close(): void;
}

let windows = 0;

/**
 * The ranking as one window over whatever opened it: the menu, a room, whose seat stays taken, or a
 * finished game. A page opened from another stands over it, and the way back finds it as it was. It opens
 * on the last of `places`, as if each were opened from the one before.
 */
export function openRankingWindow(
  parent: HTMLElement,
  places: readonly RankingPlace[],
  outside: Omit<RankingContext, 'go' | 'closed'>,
): RankingWindow {
  const copy = messages().ranking;
  const closed = new AbortController();
  const context: RankingContext = { ...outside, closed: closed.signal, go: (next) => go(next) };
  const visits: Visit[] = [];
  const prior = document.activeElement;

  const dialog = node('dialog', 'ranking-window');
  const root = node('div', 'main-menu ranking');
  root.style.setProperty('--ui-factor', String(menuSettings().uiScaleFactor));
  // The game under the window hears none of the keys pressed in it.
  root.setAttribute(FIELD_KEYS_ATTRIBUTE, '');
  const head = node('header', 'ranking-head');
  const back = node('button', 'main-menu__back');
  back.type = 'button';
  back.addEventListener('click', () => goBack());
  const title = node('h1', 'main-menu__screen-title ranking-head__title');
  title.id = `ranking-title-${++windows}`;
  title.tabIndex = -1;
  const tools = node('div', 'ranking-head__tools');
  const close = node('button', 'ranking-head__close');
  close.type = 'button';
  close.textContent = '✕';
  close.title = copy.close;
  close.setAttribute('aria-label', copy.close);
  close.addEventListener('click', () => dialog.close());
  head.append(back, title, tools, close);
  const body = node('div', 'ranking-body');
  root.append(head, body);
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
    const below = visits.at(-2);
    back.hidden = below === undefined;
    back.textContent = below === undefined ? '' : `← ${below.page.name()}`;
    title.replaceChildren(visit.page.heading);
    tools.replaceChildren(...(visit.page.tools === undefined ? [] : [visit.page.tools]));
    body.replaceChildren(visit.page.element);
  };
  function go(next: RankingPlace): void {
    const from = visits.at(-1);
    if (from !== undefined) {
      const { activeElement } = document;
      from.scrollTop = from.page.scroller().scrollTop;
      from.focused =
        activeElement instanceof HTMLElement && dialog.contains(activeElement) ? activeElement : null;
    }
    const visit: Visit = { page: pageAt(next), scrollTop: 0, focused: null };
    visits.push(visit);
    show(visit);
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
    visit.page.scroller().scrollTop = visit.scrollTop;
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
    } else if (visits.at(-1)?.page.escape?.() !== true) goBack();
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
