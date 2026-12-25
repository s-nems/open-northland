import { errorText } from '@open-northland/client-shell/diag/error-text';
import { segControl } from '@open-northland/client-shell/settings/controls';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_ROOM_NAME_LENGTH, MAX_ROOM_PASSWORD_LENGTH } from '@open-northland/net-protocol';
import { quietPasswordField, quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { field } from './parts.js';
import { regionChoice } from './region-choice.js';
import type { RegionPings, RelayRegion } from './server/region-pings.js';

/** `password`, trimmed, locks the room; it is left out for an open one. */
export interface NewRoom {
  readonly name: string;
  readonly password?: string;
  readonly ranked: boolean;
  /** Where it is played; null where no region is offered, and while none has answered. */
  readonly region: RelayRegion | null;
}

type Kind = 'ordinary' | 'ranked';

/** The card that makes a room by its kind, name, password and region. What it plays is chosen inside. */
export function createRoomCard(create: (room: NewRoom) => Promise<void>, pings: RegionPings) {
  const copy = messages().network;
  const words = messages().networkRanked.create;
  const element = node('form', 'network-menu__create');
  const name = quietTextField(node('input'));
  name.maxLength = MAX_ROOM_NAME_LENGTH;
  name.required = true;
  name.value = copy.defaultRoomName;
  const password = quietPasswordField(node('input'));
  password.maxLength = MAX_ROOM_PASSWORD_LENGTH;
  const status = node('p', 'network-menu__notice');
  status.setAttribute('role', 'status');
  const submit = node('button', 'main-menu__primary', copy.create);
  submit.type = 'submit';
  const hint = node('p', 'network-menu__muted');
  const regions = regionChoice(pings);
  regions.element.hidden = true;

  const defaultNames = { ordinary: copy.defaultRoomName, ranked: words.defaultName } as const;
  /** The kind the player asked for, which shows while it is offered. */
  let wanted: Kind = 'ordinary';
  let offered = false;
  const kind = (): Kind => (offered ? wanted : 'ordinary');
  const kinds = segControl<Kind>(
    [
      { id: 'ordinary', label: words.ordinary },
      { id: 'ranked', label: words.ranked },
    ],
    'ordinary',
    (next) => {
      wanted = next;
      paint();
    },
  );
  kinds.root.setAttribute('role', 'group');
  kinds.root.setAttribute('aria-label', words.kind);
  const [ordinaryButton, rankedButton] = kinds.root.querySelectorAll('button');

  let shown: Kind = 'ordinary';
  let disposed = false;
  let enabled = true;
  let busy = false;
  const paint = (): void => {
    const now = kind();
    const held = !enabled || busy;
    if (now !== shown) {
      // A name the player typed stays; the ready-made one goes with the kind of game.
      if (name.value.trim() === defaultNames[shown]) name.value = defaultNames[now];
      shown = now;
    }
    kinds.setActive(now);
    for (const control of [name, password, submit, ordinaryButton]) if (control) control.disabled = held;
    if (rankedButton) rankedButton.disabled = held || !offered;
    regions.hold(held);
    hint.textContent = now === 'ranked' ? words.hint : copy.createHint;
    submit.textContent = now === 'ranked' ? words.submit : copy.create;
  };
  const run = async (): Promise<void> => {
    if (!enabled || busy || disposed || !element.reportValidity()) return;
    const now = kind();
    busy = true;
    paint();
    status.textContent = now === 'ranked' ? messages().networkRanked.entering.account : copy.preparing;
    const locked = password.value.trim();
    try {
      await create({
        name: name.value.trim(),
        ranked: now === 'ranked',
        region: regions.element.hidden ? null : regions.chosen(),
        ...(locked === '' ? {} : { password: locked }),
      });
      if (!disposed) status.textContent = '';
    } catch (error) {
      if (!disposed) status.textContent = formatMessage(copy.failed, { reason: errorText(error) });
    } finally {
      busy = false;
      if (!disposed) paint();
    }
  };
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });
  const names = node('div', 'network-menu__fields');
  names.append(field(copy.roomName, name), field(copy.roomPassword, password));
  element.append(node('h2', '', copy.create), kinds.root, names, regions.element, hint, submit, status);
  paint();
  return {
    element,
    enable(value: boolean) {
      enabled = value;
      paint();
    },
    /** Whether a ranked room can be made here now. */
    offerRanked(next: boolean) {
      offered = next;
      paint();
    },
    /** Whether the room may be made in another region: not on a server of one's own. */
    offerRegions(on: boolean) {
      regions.element.hidden = !on;
    },
    dispose() {
      disposed = true;
      regions.dispose();
    },
  };
}
