import type { FolderId } from '@open-northland/map-format';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, isDisabled, setDisabled, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createPopover, type Popover } from '../../../controls/popover.js';
import type { ReplaceKind } from './replace-dialog.js';

/** A folder a moved rule can go to. */
export interface FolderChoice {
  readonly id: FolderId;
  readonly name: string;
}

export interface BulkBarDeps {
  readonly words: EditorMessages['rules']['list']['bulk'];
  /** The editor's frame, which the bar's popovers keep inside. */
  readonly frame: () => HTMLElement;
  readonly folders: () => readonly FolderChoice[];
  /** The last choice of „Przenieś do folderu”: a new folder the selection moves into. */
  readonly newFolder: { readonly label: string; readonly move: () => void };
  /** Whether every rule of the selection is left out of the game. */
  readonly allSkipped: () => boolean;
  readonly skip: (skip: boolean) => void;
  readonly move: (folder: FolderId) => void;
  /** Copy the selection below its last rule in each folder. */
  readonly duplicate: () => void;
  readonly switchAtStart: (active: boolean) => void;
  /** Swap a seat, or a place or group, the selection names for another. */
  readonly replace: (kind: ReplaceKind) => void;
  /** Shift the times of the selection's conditions. */
  readonly shiftTimes: () => void;
  /** Why the selection holds no time to shift, or null. */
  readonly shiftRefusal: () => string | null;
  readonly delete: () => void;
  readonly clear: () => void;
}

export interface BulkBar {
  readonly element: HTMLElement;
  /** Show the count of the selection and what the skip button does to it. */
  show(count: number): void;
  /** The bar's popover that is open, if one is. */
  openPopover(): Popover | undefined;
  dispose(): void;
}

/**
 * The bulk bar that stands in the count line while rules are selected: their count,
 * „Pomiń w grze” or „Przywróć do gry”, „Przenieś do folderu”, „Więcej” and „Usuń”, and a button that
 * clears the selection. An edit of „Więcej” the selection gives nothing to is unavailable with the reason.
 */
export function createBulkBar(deps: BulkBarDeps): BulkBar {
  const { words } = deps;
  const bar = element('div', 'editor-rules__bulk');
  const count = element('b', 'editor-rules__picked');
  const skip = button('on-button');
  skip.addEventListener('click', () => deps.skip(!deps.allSkipped()));
  const move = button('on-button');
  write(move, words.move);
  const more = button('on-button');
  write(more, words.more);
  const remove = button('on-button');
  write(remove, words.delete);
  remove.addEventListener('click', deps.delete);
  const clear = button('on-medallion editor-rules__unpick', GLYPH.close);
  clear.setAttribute('aria-label', words.clear);
  setTip(clear, words.clear);
  clear.addEventListener('click', deps.clear);
  bar.append(count, skip, move, more, remove, clear);

  let moveTo: Popover | null = null;
  let moreOf: Popover | null = null;
  const closeAll = (): void => {
    moveTo?.close();
    moreOf?.close();
  };
  const choices = (
    body: HTMLElement,
    rows: readonly { label: string; run: () => void; refused?: string | null }[],
  ) => {
    const list = element('ul', 'editor-rules__choices');
    for (const row of rows) {
      const choice = button('on-button editor-rules__choice');
      write(choice, row.label);
      const refused = row.refused ?? null;
      setDisabled(choice, refused !== null);
      setTip(choice, refused ?? '');
      choice.addEventListener('click', () => {
        if (isDisabled(choice)) return;
        closeAll();
        row.run();
      });
      const line = element('li', '');
      line.append(choice);
      list.append(line);
    }
    body.replaceChildren(list);
  };
  const made = (popover: Popover | null, anchor: HTMLButtonElement, label: string): Popover =>
    popover ?? createPopover(deps.frame(), anchor, 'editor-rules__choicebox', label);
  move.addEventListener('click', () => {
    moveTo = made(moveTo, move, words.move);
    moreOf?.close();
    choices(moveTo.body, [
      ...deps.folders().map((folder) => ({ label: folder.name, run: () => deps.move(folder.id) })),
      { label: deps.newFolder.label, run: deps.newFolder.move },
    ]);
    moveTo.toggle();
  });
  more.addEventListener('click', () => {
    moreOf = made(moreOf, more, words.more);
    moveTo?.close();
    choices(moreOf.body, [
      { label: words.duplicate, run: deps.duplicate },
      { label: words.switchOn, run: () => deps.switchAtStart(true) },
      { label: words.switchOff, run: () => deps.switchAtStart(false) },
      { label: words.changeSeat, run: () => deps.replace('seat') },
      { label: words.shiftTimes, run: deps.shiftTimes, refused: deps.shiftRefusal() },
      { label: words.replacePlace, run: () => deps.replace('place') },
    ]);
    moreOf.toggle();
  });

  return {
    element: bar,
    show(picked) {
      write(count, formatMessage(words.picked, { count: picked }));
      write(skip, deps.allSkipped() ? words.restore : words.skip);
    },
    openPopover: () => [moveTo, moreOf].find((popover) => popover?.open === true) ?? undefined,
    dispose() {
      moveTo?.dispose();
      moreOf?.dispose();
    },
  };
}
