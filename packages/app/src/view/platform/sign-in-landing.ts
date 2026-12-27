import { handOver, otherLanding } from '@open-northland/client-shell/api/sign-in-landing';
import { bcp47Tag, messages } from '@open-northland/i18n';
import type { Landing } from '@open-northland/platform/port-sign-in';

/** The window of a sign-in through another service, back on this machine: hands what it brought to the page that
 *  waits and goes. It stands in place of the game. */
export async function showSignInLanding(
  landing: Landing,
  page: Pick<Window, 'close' | 'location'> = window,
): Promise<void> {
  const copy = messages().account.outside;
  const heard = await handOver(landing);
  const elsewhere = heard ? null : otherLanding(page.location.href);
  if (elsewhere !== null) {
    page.location.replace(elsewhere);
    return;
  }
  const root = document.createElement('main');
  root.className = 'device-notice';
  root.lang = bcp47Tag();
  const card = document.createElement('div');
  card.className = 'device-notice__card';
  const text = document.createElement('p');
  text.className = 'device-notice__body';
  text.setAttribute('role', 'status');
  text.textContent = heard ? copy.landed : copy.unawaited;
  card.append(text);
  root.append(card);
  document.body.append(root);
  // The browser keeps a window the player opened by a link: the text is for that one.
  if (heard) page.close();
}
