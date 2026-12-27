import { messages } from '@open-northland/i18n';
import { MAX_ROOM_NAME_LENGTH, MAX_ROOM_PASSWORD_LENGTH } from '@open-northland/net-protocol';
import { quietPasswordField, quietTextField } from '@open-northland/ui/parts/text-field';
import { node, textButton } from '../dom.js';
import { menuDialog } from './dialog.js';
import { ICON } from './icons.js';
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

const KINDS = ['ordinary', 'ranked'] as const;
type Kind = (typeof KINDS)[number];

interface NewRoomDeps {
  readonly anchor: HTMLElement;
  /** Asks for the room; rejects where there is no game to open it on. */
  readonly create: (room: NewRoom) => Promise<void>;
  readonly tell: (text: string) => void;
  readonly failed: (error: unknown) => void;
  readonly pings: RegionPings;
  /** Whether a ranked room can be made here now. */
  readonly offersRanked: () => boolean;
  /** Whether the room may be made in another region: not on a server of one's own. */
  readonly offersRegions: () => boolean;
  /** Runs after every way out of it, by which the player takes back a room asked for. */
  readonly closed: () => void;
}

let groups = 0;

/** The dialog that makes a room by its kind, name, region and password. What it plays is chosen inside. What the
 *  player typed stays for the next time. */
export function newRoomDialog({
  anchor,
  create,
  tell,
  failed,
  pings,
  offersRanked,
  offersRegions,
  closed,
}: NewRoomDeps) {
  const copy = messages().network;
  const words = messages().networkRanked.create;
  const group = `network-kind-${++groups}`;
  /** Changes as the dialog closes: what was asked for before is none of its business any more. */
  let turn = 0;
  let busy = false;
  const dialog = menuDialog({
    anchor,
    title: copy.newRoom,
    className: 'network-new-room',
    closed() {
      turn++;
      busy = false;
      closed();
    },
  });
  const form = node('form');

  /** What the player chose, kept while no ranked room can be made. */
  let wanted: Kind = 'ordinary';
  const inputs = new Map<Kind, HTMLInputElement>();
  const kinds = node('div', 'network-kinds');
  kinds.setAttribute('role', 'radiogroup');
  kinds.setAttribute('aria-label', words.kind);
  for (const kind of KINDS) {
    const input = node('input');
    input.type = 'radio';
    input.name = group;
    input.addEventListener('change', () => {
      wanted = kind;
      paint();
    });
    inputs.set(kind, input);
    const tile = node('label', 'network-choice');
    tile.append(
      input,
      node('strong', '', words[kind]),
      node('span', 'network-small network-muted', words.about[kind]),
    );
    input.insertAdjacentHTML('afterend', kind === 'ranked' ? ICON.swords : ICON.group);
    kinds.append(tile);
  }
  const name = quietTextField(node('input', 'network-input'));
  name.maxLength = MAX_ROOM_NAME_LENGTH;
  name.value = copy.defaultRoomName;
  const nameField = node('label', 'network-field');
  nameField.append(node('span', '', copy.roomName), name);
  const regions = regionChoice(pings);
  const password = quietPasswordField(node('input', 'network-input'));
  password.maxLength = MAX_ROOM_PASSWORD_LENGTH;
  password.setAttribute('aria-label', copy.joinPassword);
  const lock = node('button', 'main-menu__toggle');
  lock.type = 'button';
  lock.setAttribute('role', 'switch');
  lock.setAttribute('aria-label', copy.password);
  let locks = false;
  lock.addEventListener('click', () => {
    locks = !locks;
    paint();
    if (locks) password.focus();
  });
  const lockLine = node('div', 'network-field__line');
  lockLine.append(node('span', '', copy.password), lock);
  const lockField = node('div', 'network-field');
  lockField.append(lockLine, password);
  /** Holds why there is no room yet. */
  const news = node('div', 'network-dialog__news');
  dialog.body.append(kinds, nameField, regions.element, lockField, news);
  const submit = node('button', 'main-menu__primary is-small', copy.create);
  const foot = node('footer', 'menu-panel__foot');
  foot.append(textButton('main-menu__ghost', copy.cancel, dialog.close), submit);
  form.append(dialog.body, foot);
  dialog.element.append(form);

  let disposed = false;
  let enabled = true;
  const chosen = (): Kind => (offersRanked() ? wanted : 'ordinary');
  function paint(): void {
    const now = chosen();
    const held = !enabled || busy;
    for (const [kind, input] of inputs) {
      input.checked = kind === now;
      input.disabled = held || (kind === 'ranked' && !offersRanked());
    }
    nameField.hidden = now === 'ranked';
    regions.element.hidden = !offersRegions();
    regions.hold(held);
    lock.classList.toggle('is-on', locks);
    lock.setAttribute('aria-checked', String(locks));
    password.hidden = !locks;
    for (const control of [name, password, lock, submit]) control.disabled = held;
  }
  async function run(): Promise<void> {
    if (!enabled || busy || disposed) return;
    const now = chosen();
    const title = now === 'ranked' ? words.defaultName : name.value.trim();
    if (title === '') {
      name.focus();
      return;
    }
    const secret = locks ? password.value.trim() : '';
    if (locks && secret === '') {
      password.focus();
      return;
    }
    const mine = turn;
    busy = true;
    paint();
    tell(now === 'ranked' ? messages().networkRanked.entering.account : copy.preparing);
    try {
      await create({
        name: title,
        ranked: now === 'ranked',
        region: regions.element.hidden ? null : regions.chosen(),
        ...(secret === '' ? {} : { password: secret }),
      });
    } catch (error) {
      if (turn === mine) failed(error);
    } finally {
      if (turn === mine) {
        busy = false;
        paint();
      }
    }
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });
  return {
    news,
    open(ranked: boolean): void {
      wanted = ranked ? 'ranked' : 'ordinary';
      paint();
      dialog.open();
    },
    close: dialog.close,
    get isOpen(): boolean {
      return dialog.isOpen;
    },
    enable(on: boolean): void {
      enabled = on;
      paint();
    },
    dispose(): void {
      disposed = true;
      regions.dispose();
      dialog.close();
    },
  };
}
