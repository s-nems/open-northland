import { segControl } from '@open-northland/client-shell/settings/controls';
import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import { node } from '../../../dom.js';

export interface SpeedCardView {
  readonly speeds: readonly number[];
  readonly speed: number;
  /** Null while not known. */
  readonly peaceMinutes: number | null;
  /** Null for a player who only reads it. */
  readonly pick: { readonly disabled: boolean } | null;
}

/** The speed of the match, and what every ranked game is played by. */
export function speedCard(onSpeed: (speed: number) => void) {
  const copy = messages().networkRanked.room;
  const root = node('section', 'network-room__card network-speed');
  const read = node('strong', 'network-speed__value');
  let pick = segControl<string>([], '', () => undefined);
  let listed = '';
  const head = node('header', 'network-speed__head');
  head.append(node('h3', '', copy.speed), pick.root, read);
  const peace = node('li');
  const rules = node('ul', 'network-speed__rules');
  rules.append(
    peace,
    node('li', '', formatMessage(copy.pauses, { pauses: RANKED_PAUSES })),
    node('li', '', copy.leaving),
  );
  root.append(head, rules);

  /** The slowest first. */
  function lay(speeds: readonly number[]): void {
    const key = speeds.join();
    if (key === listed) return;
    listed = key;
    const next = segControl(
      [...speeds].sort((a, b) => a - b).map((speed) => ({ id: String(speed), label: `×${speed}` })),
      '',
      (id) => onSpeed(Number(id)),
    );
    next.root.setAttribute('role', 'group');
    next.root.setAttribute('aria-label', copy.speed);
    pick.root.replaceWith(next.root);
    pick = next;
  }
  return {
    root,
    update(view: SpeedCardView): void {
      lay(view.speeds);
      pick.setActive(String(view.speed));
      pick.root.hidden = view.pick === null;
      for (const each of pick.root.querySelectorAll('button')) each.disabled = view.pick?.disabled !== false;
      read.hidden = view.pick !== null;
      read.textContent = `×${view.speed}`;
      peace.hidden = view.peaceMinutes === null;
      if (view.peaceMinutes !== null)
        peace.textContent = formatMessage(copy.peace, { minutes: view.peaceMinutes });
    },
  };
}
