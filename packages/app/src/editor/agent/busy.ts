import { openEditorDialogs } from '../controls/dialog.js';

/** How long a write, or a read of the ground a stroke is changing, waits for what the player holds open
 *  before the tools answer that the player is busy. An agent design value: long enough for a click to
 *  end, short of a client giving up. */
export const BUSY_WAIT_MS = 2500;
/** How often a waiting call looks again. */
export const BUSY_POLL_MS = 100;

/** Something the player holds open that an agent's edit must wait for: in English what it is, as the
 *  tools say "the player has ... open", else null. */
export type BusySource = () => string | null;

/** What each thing the player holds is called after "the player has"; `view` is a map view being built
 *  (after a resize, a switch of scope or a settings change), under which a write would reach no view. */
export const BUSY_WORDS = {
  group: 'an edit',
  dialog: 'a dialog',
  pointer: 'a stroke or a drag',
  hold: 'a window that holds the editor',
  typing: 'typing in a field',
  view: 'a map view still loading',
} as const;

/** What the player holds open in an editor session beside its view: a group of the history (a stroke
 *  or a dialog's change), an editor dialog, and typing a field has not handed to the map yet. */
export function editorBusy(
  history: { readonly grouped: boolean },
  saver: { readonly typing: boolean },
): readonly BusySource[] {
  return [
    () => (history.grouped ? BUSY_WORDS.group : null),
    () => (openEditorDialogs() > 0 ? BUSY_WORDS.dialog : null),
    () => (saver.typing ? BUSY_WORDS.typing : null),
  ];
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** What the first busy source of `sources` names, else null. */
export function busyNow(sources: readonly BusySource[]): string | null {
  for (const source of sources) {
    const busy = source();
    if (busy !== null) return busy;
  }
  return null;
}

/** Resolves once `busy` names nothing, or after {@link BUSY_WAIT_MS} of it naming something. */
export async function waitWhileBusy(busy: BusySource): Promise<void> {
  for (let waited = 0; busy() !== null && waited < BUSY_WAIT_MS; waited += BUSY_POLL_MS)
    await sleep(BUSY_POLL_MS);
}
