import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { button } from './parts.js';

/** The line over the hall: whom the player goes by, and the way out. */
export function connectionBar(disconnect: () => void) {
  const element = node('div', 'network-menu__account');
  const name = node('strong');
  name.setAttribute('role', 'status');
  element.append(name, button(messages().network.disconnect, disconnect));
  return { element, name };
}
