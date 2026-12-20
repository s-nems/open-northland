import { QUICKSAVE_SLOT } from '@open-northland/client-shell/runtime/save-load/quicksave-slot';
import { formatMessage, messages } from '@open-northland/i18n';
import { createHudConfirm, type SystemConfirmCopy } from '@open-northland/ui/confirm';
import { createCentreNotice } from '../../../hud/dom/centre-notice.js';
import type { SaveLoadSession } from './controller.js';

/** How long a quick key's report stands in the middle of the screen. */
const REPORT_MS = 2500;

export interface QuickSaveDeps {
  readonly session: Pick<
    SaveLoadSession,
    'saveGame' | 'listSaves' | 'loadSave' | 'forcePause' | 'releaseForcedPause'
  >;
  readonly confirm: (copy: SystemConfirmCopy) => Promise<boolean>;
  /** Tell the player how a key's save or load went, since no panel is open to say it. */
  readonly report: (text: string) => void;
}

export interface QuickSave {
  /** Write the running game into the quicksave slot. */
  save(): Promise<void>;
  /** Ask, then load the quicksave slot the way the load panel loads a save, whatever its world. */
  load(): Promise<void>;
}

/** The quicksave and quickload keys: one reserved slot, written and read through the save controller,
 *  so a quickload follows the panel's eligibility, relaunch and validation. A press while the last one
 *  is still at work does nothing. */
export function createQuickSave(deps: QuickSaveDeps): QuickSave {
  let busy = false;
  const once = async (work: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      await work();
    } finally {
      busy = false;
    }
  };
  return {
    save: () =>
      once(async () => {
        const outcome = await deps.session.saveGame(QUICKSAVE_SLOT);
        deps.report(
          outcome.kind === 'saved'
            ? messages().saveList.quickSaved
            : outcome.kind === 'refused'
              ? messages().film.cannotSave
              : messages().hud.saveFailed,
        );
      }),
    load: () =>
      once(async () => {
        const copy = messages().saveList;
        const slot = (await deps.session.listSaves()).find((listed) => listed.id === QUICKSAVE_SLOT);
        if (slot === undefined) {
          deps.report(copy.noQuicksave);
          return;
        }
        // The question holds the game as the menu does, so declining leaves it as it stood.
        deps.session.forcePause();
        const confirmed = await deps.confirm({
          title: copy.loadTitle,
          message: formatMessage(copy.loadConfirm, { name: slot.name }),
          cancel: copy.cancel,
          confirm: copy.load,
        });
        if (!confirmed) {
          deps.session.releaseForcedPause();
          return;
        }
        const outcome = await deps.session.loadSave(slot.id);
        if (outcome.kind === 'loading') return;
        deps.session.releaseForcedPause();
        if (outcome.kind === 'rejected') deps.report(messages().hud.loadErrors[outcome.reason]);
      }),
  };
}

/** The quick keys over the game's HUD `plane`: its confirm asks, a centre notice reports. */
export function mountQuickSave(
  plane: HTMLElement,
  session: QuickSaveDeps['session'],
): QuickSave & { dispose(): void } {
  const notice = createCentreNotice(plane, REPORT_MS);
  const quick = createQuickSave({
    session,
    confirm: createHudConfirm(plane),
    report: (text) => notice.show({ title: text }),
  });
  return { ...quick, dispose: () => notice.dispose() };
}
