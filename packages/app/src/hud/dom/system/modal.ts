import { dismissOnBackdropClick } from '@open-northland/ui/parts/backdrop-dismiss';
import { createHudPlane, type HudPlane } from '@open-northland/ui/root';
import { isReportDialog } from '../../../diag/report/dialog.js';

const ESCAPE_KEY = 'Escape';
const TAB_KEY = 'Tab';
/** What the keyboard walks inside a modal's panel; a closed `<details>` keeps only its summary. */
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), summary, [tabindex="0"]';

export interface SystemModalDeps {
  /** The plane the page's HUD stands on, whose scale the modal's plane follows. */
  readonly hud: Pick<HudPlane, 'element' | 'currentScale'>;
  /** The panel the keyboard walks now; an alert dialog over it takes the walk while it is open. */
  readonly panel: () => HTMLElement;
  /** Esc while the modal is open: the innermost step back is its owner's. */
  readonly escape: () => void;
  /** A click on the backdrop. */
  readonly dismiss: () => void;
  /** The HUD's plane changed size: the modal's plane took its scale, and its owner may redraw. */
  readonly resized?: () => void;
  /** Where the keyboard goes on closing when what held it before is gone, hidden or the page itself;
   *  absent, the keyboard goes back only to a control still on the page. */
  readonly fallback?: () => HTMLElement;
  readonly signal: AbortSignal;
}

/** A modal over the page: its backdrop and HUD plane, which the owner fills with its windows. */
export interface SystemModal {
  readonly plane: HudPlane;
  isOpen(): boolean;
  /** Show it: the rest of the page sleeps, an open bug report dialog excepted, and the plane takes the
   *  HUD's scale. */
  open(): void;
  /** Hide it: the page wakes and the keyboard goes back where it was. */
  close(): void;
  dispose(): void;
}

/**
 * The modal under the game's system menu and the editor's: a backdrop over the page with a HUD plane at
 * the HUD's scale, followed live; while it is open it takes every key, Esc stepping back as its owner
 * says and Tab walking only the panel shown.
 */
export function createSystemModal(deps: SystemModalDeps): SystemModal {
  const backdrop = document.createElement('div');
  backdrop.className = 'on-system-backdrop';
  backdrop.hidden = true;
  const scale = deps.hud.currentScale;
  const plane = createHudPlane(scale());
  plane.element.classList.add('on-system-plane');
  backdrop.append(plane.element);
  document.body.append(backdrop);
  let previousFocus: Element | null = null;
  const inert = new Map<HTMLElement, boolean>();
  dismissOnBackdropClick([backdrop], deps.dismiss);

  const onKey = (event: KeyboardEvent): void => {
    // A modal the page dropped without closing it holds no keys.
    if (backdrop.hidden || !backdrop.isConnected) return;
    event.stopPropagation();
    if (event.key === ESCAPE_KEY) {
      event.preventDefault();
      deps.escape();
      return;
    }
    if (event.key !== TAB_KEY) return;
    const panel = plane.element.querySelector<HTMLElement>('[role="alertdialog"]') ?? deps.panel();
    const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.closest('details:not([open])') === null || el.tagName === 'SUMMARY',
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    const outside = !panel.contains(document.activeElement);
    if (event.shiftKey && (document.activeElement === first || outside)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (document.activeElement === last || outside)) {
      event.preventDefault();
      first?.focus();
    }
  };
  document.addEventListener('keydown', onKey, { signal: deps.signal });
  // The committed HUD scale, which a window resize reaches only once the page's viewport has settled.
  const resize = new ResizeObserver(() => {
    void plane.setUiScale(scale());
    deps.resized?.();
  });
  resize.observe(deps.hud.element);

  const focusBack = (): void => {
    const held = previousFocus;
    previousFocus = null;
    const usable = held instanceof HTMLElement && held.isConnected;
    if (deps.fallback === undefined) {
      if (usable) held.focus();
      return;
    }
    const shown = usable && held !== document.body && held.closest('[hidden]') === null;
    (shown ? held : deps.fallback()).focus({ preventScroll: true });
  };
  const close = (): void => {
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    for (const [element, prior] of inert) element.inert = prior;
    inert.clear();
    focusBack();
  };
  return {
    plane,
    isOpen: () => !backdrop.hidden,
    open() {
      if (!backdrop.hidden) return;
      previousFocus = document.activeElement;
      for (const child of document.body.children) {
        // An open bug report dialog stands above the modal and stays usable.
        if (child instanceof HTMLElement && child !== backdrop && !isReportDialog(child)) {
          inert.set(child, child.inert);
          child.inert = true;
        }
      }
      void plane.setUiScale(scale());
      backdrop.hidden = false;
    },
    close,
    dispose() {
      close();
      resize.disconnect();
      backdrop.remove();
    },
  };
}
