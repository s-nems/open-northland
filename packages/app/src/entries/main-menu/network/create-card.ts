import { errorText } from '@open-northland/client-shell/diag/error-text';
import { segControl } from '@open-northland/client-shell/settings/controls';
import type { RankedSettings } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import {
  MAX_ROOM_NAME_LENGTH,
  MAX_ROOM_PASSWORD_LENGTH,
  type RankedMapChoice,
} from '@open-northland/net-protocol';
import { quietPasswordField, quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { field } from './parts.js';
import { aboutMaps, captioned, mapChoiceControl } from './ranked/map-choice.js';
import { nationPicker, rememberedNations, rememberNations } from './ranked/nations.js';

/** `password`, trimmed, locks the room; it is left out for an open one. */
export interface NewRoom {
  readonly name: string;
  readonly password?: string;
  /** What a ranked room is made with; left out for an ordinary one. */
  readonly ranked?: { readonly choice: RankedMapChoice; readonly nations: readonly number[] };
}

/** What a ranked room can be made with now. */
export type RankedOffer = Pick<RankedSettings, 'pool' | 'nations' | 'vetoes' | 'speed' | 'peaceMinutes'>;

type Kind = 'ordinary' | 'ranked';

/** The card that makes a room by its name and password. What an ordinary one plays is chosen inside; a
 *  ranked one takes its map and the player's nations here. */
export function createRoomCard(
  create: (room: NewRoom) => Promise<void>,
  mapTitle: (mapId: string) => string = (mapId) => mapId,
) {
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
  const ordinaryHint = node('p', 'network-menu__muted', copy.createHint);

  const defaultNames = { ordinary: copy.defaultRoomName, ranked: words.defaultName } as const;
  /** The kind the player asked for, which shows while it is offered. */
  let wanted: Kind = 'ordinary';
  let offer: RankedOffer | null = null;
  let choice: RankedMapChoice = { kind: 'random' };
  let nations: readonly number[] = [];
  const kind = (): Kind => (wanted === 'ranked' && offer !== null ? 'ranked' : 'ordinary');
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
  const maps = mapChoiceControl(mapTitle, (next) => {
    choice = next;
    paint();
  });
  const mapHint = node('p', 'network-menu__muted');
  const picker = nationPicker(node('span', 'network-nations__caption'), (next) => {
    nations = next;
    rememberNations(next);
    paint();
  });
  const fixed = node('p', 'network-menu__muted');
  const ranked = node('div', 'network-menu__ranked-setup');
  ranked.append(captioned(words.map, maps.root), mapHint, picker.root, fixed);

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
    if (rankedButton) rankedButton.disabled = held || offer === null;
    element.classList.toggle('is-ranked', now === 'ranked');
    ordinaryHint.hidden = now === 'ranked';
    ranked.hidden = now !== 'ranked';
    submit.textContent = now === 'ranked' ? words.submit : copy.create;
    if (offer === null) return;
    maps.update(
      offer.pool.map(({ map }) => map),
      choice,
      held,
    );
    mapHint.textContent = aboutMaps(words.vetoHint, offer.vetoes);
    mapHint.hidden = choice.kind === 'map' || offer.vetoes === 0;
    picker.update(offer.nations, nations, held);
    fixed.textContent = formatMessage(words.fixed, { speed: offer.speed, minutes: offer.peaceMinutes });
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
        ...(locked === '' ? {} : { password: locked }),
        ...(now === 'ranked' ? { ranked: { choice, nations } } : {}),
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
  const fields = node('div', 'network-menu__create-fields');
  fields.append(field(copy.roomName, name), field(copy.roomPassword, password));
  element.append(node('h2', '', copy.create), kinds.root, fields, ordinaryHint, ranked, submit, status);
  paint();
  return {
    element,
    enable(value: boolean) {
      enabled = value;
      paint();
    },
    /** What ranked games are played under now, null while none can be made here. */
    offerRanked(next: RankedOffer | null) {
      offer = next;
      if (next !== null) {
        const kept = nations.filter((nation) => next.nations.includes(nation));
        nations = kept.length > 0 ? kept : rememberedNations(next.nations);
        const { mapId } = choice.kind === 'map' ? choice : { mapId: null };
        if (mapId !== null && !next.pool.some(({ map }) => map === mapId)) choice = { kind: 'random' };
      }
      paint();
    },
    dispose() {
      disposed = true;
    },
  };
}
