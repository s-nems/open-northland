import { currentLocale, type Locale, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { sentence } from './sentence.js';

/** The page with the whole terms and the privacy policy, in each menu language. */
const TERMS_PAGES: Readonly<Record<Locale, string>> = {
  eng: 'https://opennorthland.org/terms/',
  pol: 'https://opennorthland.org/pl/terms/',
  ger: 'https://opennorthland.org/de/terms/',
  rus: 'https://opennorthland.org/ru/terms/',
  ita: 'https://opennorthland.org/it/terms/',
  chs: 'https://opennorthland.org/zh-Hans/terms/',
  cht: 'https://opennorthland.org/zh-Hant/terms/',
};

/** Where the privacy policy begins on that page. */
const PRIVACY_PART = '#privacy';

/** What a player agrees to with a new account. They accept the terms; the privacy policy only informs. */
export function acceptedTerms(): HTMLElement {
  const { accept, link, privacyLink } = messages().account.terms;
  const page = TERMS_PAGES[currentLocale()];
  const line = node('p', 'account-window__muted');
  line.append(
    ...sentence(accept, {
      terms: pageLink(link, page),
      privacy: pageLink(privacyLink, `${page}${PRIVACY_PART}`),
    }),
  );
  return line;
}

function pageLink(text: string, address: string): HTMLAnchorElement {
  const link = node('a', 'account-terms__link', text);
  link.href = address;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}
