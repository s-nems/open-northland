import type { StageId } from '@open-northland/editor/model';

/** The side stages that carry a hint card (UI.md "Map view"). */
export const HINT_STAGES = ['terrain', 'objects', 'players', 'check'] as const satisfies readonly StageId[];
export type HintStage = (typeof HINT_STAGES)[number];

/** The viewer's preference: which hint cards they dismissed, one list for every map of this browser. */
const DISMISSED_KEY = 'open-northland.editor.dismissedHints';

/** The part of the browser's storage the dismissals are kept in. */
export type HintStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The browser's storage, or none where reading the accessor itself throws. */
export function viewerStorage(): HintStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function isHintStage(stage: StageId): stage is HintStage {
  return (HINT_STAGES as readonly StageId[]).includes(stage);
}

/** The hint cards the viewer dismissed, kept beyond the page in `storage` where it lets them be. */
export interface DismissedHints {
  has(stage: HintStage): boolean;
  dismiss(stage: HintStage): void;
  /** „Pokaż wskazówki etapów”: every card shows again. */
  clear(): void;
}

/** What `storage` holds, read once; storage that is missing, throws or holds anything but a list of
 *  stages reads as nothing dismissed. A refused write keeps the dismissal for the page alone. */
export function createDismissedHints(storage: HintStorage | undefined): DismissedHints {
  const dismissed = new Set<HintStage>();
  try {
    const stored: unknown = JSON.parse(storage?.getItem(DISMISSED_KEY) ?? '[]');
    if (Array.isArray(stored))
      for (const stage of HINT_STAGES) if (stored.includes(stage)) dismissed.add(stage);
  } catch {
    // Unreadable: every card shows.
  }
  const keep = (): void => {
    try {
      storage?.setItem(DISMISSED_KEY, JSON.stringify([...dismissed]));
    } catch {
      // A convenience: the cards come back on the next page.
    }
  };
  return {
    has: (stage) => dismissed.has(stage),
    dismiss(stage) {
      if (dismissed.has(stage)) return;
      dismissed.add(stage);
      keep();
    },
    clear() {
      dismissed.clear();
      keep();
    },
  };
}
