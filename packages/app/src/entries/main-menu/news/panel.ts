import { bcp47Tag, currentLocale, formatMessage, messages } from '@open-northland/i18n';
import { GAME_VERSION } from '@open-northland/platform/build-version';
import { servedByBrowser } from '@open-northland/platform/host';
import { node } from '../dom.js';
import { type MenuNews, type NewsEntryView, newsPanelModel } from './model.js';
import { formatEventStart } from './when.js';

/** How often an event that began or ended changes its line while the main screen shows. */
const REFRESH_INTERVAL_MS = 60_000;
/** What the panel knows before the answers come, and offline. */
const NOTHING_FETCHED: MenuNews = { news: null, feed: null };

interface NewsLine {
  readonly text: string;
  /** Opens in the player's browser; the desktop shell hands the link to the system. */
  readonly url: string | null;
  /** The entry's longer text, for the pointer's tip. */
  readonly tip?: string | null;
  /** What following the link does, set apart in the line. */
  readonly action?: string;
}

function entryLine(entry: NewsEntryView, nowMs: number): NewsLine {
  const { live } = messages().mainMenu.news;
  const when =
    entry.startsAt === null
      ? []
      : [entry.startsAt <= nowMs ? live : formatEventStart(entry.startsAt, bcp47Tag())];
  return { text: [...when, entry.title].join(' · '), url: entry.url, tip: entry.text };
}

function newsLines(data: MenuNews, nowMs: number): readonly NewsLine[] {
  const copy = messages().mainMenu.news;
  const { notice, entries, changelogUrl } = newsPanelModel(data, nowMs, currentLocale(), {
    version: GAME_VERSION,
    browser: servedByBrowser(),
  });
  const version = formatMessage(copy.version, { version: GAME_VERSION });
  return [
    ...(notice === null
      ? []
      : [
          {
            text: formatMessage(copy.updateAvailable, { version: notice.version }),
            url: notice.url,
            action: copy.download,
          },
        ]),
    ...entries.map((entry) => entryLine(entry, nowMs)),
    { text: changelogUrl === null ? version : `${version} · ${copy.changelog}`, url: changelogUrl },
  ];
}

function lineElement({ text, url, tip, action }: NewsLine): HTMLElement {
  const line = node(url === null ? 'span' : 'a', 'main-menu__news-line', text);
  if (line instanceof HTMLAnchorElement && url !== null) {
    line.href = url;
    line.target = '_blank';
    line.rel = 'noopener noreferrer';
  }
  if (tip !== undefined && tip !== null) line.title = tip;
  if (action !== undefined) {
    line.classList.add('is-update');
    line.append(' ', node('span', 'main-menu__news-action', action));
  }
  return line;
}

/** The news, the update notice and the version as quiet lines in a corner of `host`, until `signal`. */
export function mountNewsPanel(
  host: HTMLElement,
  news: Promise<MenuNews>,
  signal: AbortSignal,
  now: () => number = Date.now,
): void {
  const panel = node('aside', 'main-menu__news');
  panel.setAttribute('aria-label', messages().mainMenu.news.heading);
  host.append(panel);
  let shown = '';
  const render = (data: MenuNews): void => {
    const lines = newsLines(data, now());
    const key = JSON.stringify(lines);
    // Lines that stay keep their elements, and with them the focus.
    if (key === shown) return;
    shown = key;
    panel.replaceChildren(...lines.map(lineElement));
  };
  render(NOTHING_FETCHED);
  void news.then((data) => {
    if (signal.aborted) return;
    render(data);
    const timer = setInterval(() => render(data), REFRESH_INTERVAL_MS);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  });
}
