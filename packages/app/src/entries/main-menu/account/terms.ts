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

/** What a new account means: what others see, the terms in short and the links to all of them. The player
 *  accepts the terms; the privacy policy only informs. */
export function newAccountNotes(): readonly Node[] {
  const copy = messages().account;
  const { terms } = copy;
  const list = node('ul', 'account-terms__list');
  list.append(...[terms.play, terms.data, terms.leave].map((text) => node('li', '', text)));
  const page = TERMS_PAGES[currentLocale()];
  const accept = node('p');
  accept.append(
    ...sentence(terms.accept, {
      terms: pageLink(terms.link, page),
      privacy: pageLink(terms.privacyLink, `${page}${PRIVACY_PART}`),
    }),
  );
  const box = node('section', 'account-terms');
  box.append(node('h3', 'account-terms__title', terms.title), list, accept);
  return [node('p', 'account-window__public', copy.public), box];
}

function pageLink(text: string, address: string): HTMLAnchorElement {
  const link = node('a', 'account-terms__link', text);
  link.href = address;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}
