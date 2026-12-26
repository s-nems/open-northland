import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { HudNav } from '../dom/nav.js';
import type { NavEntryId } from './nav-effects.js';

/** Whether the seat's orders are refused, carried into the panel once a frame. */
export interface OrdersRefusal {
  /** Why the seat's orders are refused now; null while they are accepted. */
  reason(): string | null;
  /** A change marks or clears the construction entry's refusal, and a new refusal drops what the seat
   *  held. The standing line shows the reason except to a watcher, who chose to give no orders. */
  set(reason: string | null, watching: boolean): void;
  dispose(): void;
}

export interface OrdersRefusalDeps {
  readonly plane: HTMLElement;
  readonly nav: Pick<HudNav<NavEntryId>, 'setUnavailable'>;
  /** Drop a held placement or plan and shut the construction window. */
  readonly dropHeld: () => void;
}

export function createOrdersRefusal(deps: OrdersRefusalDeps): OrdersRefusal {
  let current: string | null = null;
  const line = element('p', 'on-refusal-line');
  line.setAttribute('role', 'status');
  setHidden(line, true);
  deps.plane.append(line);
  return {
    reason: () => current,
    set(reason, watching) {
      setHidden(line, reason === null || watching);
      if (reason === current) return;
      current = reason;
      line.textContent = reason ?? '';
      deps.nav.setUnavailable('build', reason);
      if (reason !== null) deps.dropHeld();
    },
    dispose: () => line.remove(),
  };
}
