import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { button } from './parts.js';

/** The line over the hall: whom the player goes by, on which server, and the way out. */
export function connectionBar(disconnect: () => void) {
  const element = node('div', 'network-menu__account');
  const name = node('strong');
  name.setAttribute('role', 'status');
  const server = node('span', 'network-menu__server');
  element.append(name, server, button(messages().network.disconnect, disconnect));
  return { element, name, server };
}
