import { currentLocale, type Locale, messages } from '@open-northland/i18n';
import { node } from '../dom.js';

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

/** What a new account means: what others see, the terms in short and the link to all of them. */
export function newAccountNotes(): readonly Node[] {
  const copy = messages().account;
  const { terms } = copy;
  const list = node('ul', 'account-terms__list');
  list.append(...[terms.play, terms.data, terms.leave].map((text) => node('li', '', text)));
  const link = node('a', 'account-terms__link', terms.link);
  link.href = TERMS_PAGES[currentLocale()];
  link.target = '_blank';
  link.rel = 'noopener';
  const accept = node('p');
  const [before = '', after = ''] = terms.accept.split('{link}');
  accept.append(before, link, after);
  const box = node('section', 'account-terms');
  box.append(node('h3', 'account-terms__title', terms.title), list, accept);
  return [node('p', 'account-window__public', copy.public), box];
}
