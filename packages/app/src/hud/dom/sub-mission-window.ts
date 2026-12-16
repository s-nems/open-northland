import { messages } from '@open-northland/i18n';
import type { SubMissionTransition } from '@open-northland/sim';
import {
  holdHudKeys,
  openSystemDialog,
  systemDialogBody,
  systemDialogButton,
} from '@open-northland/ui/confirm';
import { createHudPlane, HUD_DOM_Z } from '@open-northland/ui/root';

export interface SubMissionWindow {
  /** The handover failed: offer a retry, and staying on this map when the world is still there. */
  failed(retry: () => void, stay?: () => void): void;
  /** The handover cannot be made, for the reason `why` says: offer staying on this map. */
  refused(why: string, stay: () => void): void;
  dispose(): void;
}

/** The note that holds the paused game while a map script hands over to its sub-mission or back to the
 *  parent map. It cannot be dismissed: the handover either leaves this map or fails into a choice. It has
 *  its own plane above the game's, since a handover that fails late does so after the game and its HUD
 *  were torn down. */
export function openSubMissionWindow(scale: number, kind: SubMissionTransition['kind']): SubMissionWindow {
  const copy = messages().subMission;
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', inset: '0', zIndex: String(HUD_DOM_Z + 1) });
  const plane = createHudPlane(scale);
  host.append(plane.element);
  document.body.append(host);
  const dialog = openSystemDialog(plane.element, kind === 'end' ? copy.returnTitle : copy.title, copy.stay);
  dialog.frame.element.querySelector('.on-window__close')?.remove();
  const { message, actions } = systemDialogBody(dialog.frame, copy.loading);
  message.setAttribute('role', 'status');
  actions.hidden = true;
  const release = holdHudKeys(
    plane.element,
    () => [...actions.querySelectorAll('button')],
    () => {},
  );
  dialog.frame.open();
  let open = true;
  const dispose = (): void => {
    if (!open) return;
    open = false;
    release();
    dialog.close();
    host.remove();
  };
  const choose = (then: () => void) => () => {
    dispose();
    then();
  };
  /** Shows `text` over `buttons`, the last of them focused. */
  const settle = (text: string, buttons: readonly HTMLButtonElement[]): void => {
    message.textContent = text;
    actions.replaceChildren(...buttons);
    actions.hidden = false;
    buttons.at(-1)?.focus();
  };
  return {
    failed(retry, stay) {
      settle(copy.failed, [
        ...(stay === undefined ? [] : [systemDialogButton(copy.stay, choose(stay))]),
        systemDialogButton(copy.retry, choose(retry)),
      ]);
    },
    refused(why, stay) {
      settle(why, [systemDialogButton(copy.stay, choose(stay))]);
    },
    dispose,
  };
}
