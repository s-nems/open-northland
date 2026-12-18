import { formatMessage, messages } from '@open-northland/i18n';
import { slipColumn } from '@open-northland/ui/layout/slip-column';
import { setAttribute, setHidden, write } from '@open-northland/ui/parts/dom';

/** The mark of the questions that wait for the viewer: a red plate beside the column's tabs that opens
 *  the oldest one. It stands while any waits and its window is shut. */
export interface PendingQuestions {
  update(count: number): void;
  dispose(): void;
}

/** The plate is built once a question first waits. */
export function createPendingQuestions(plane: HTMLElement, onOpen: () => void): PendingQuestions {
  let built: PendingQuestions | null = null;
  return {
    update(count) {
      if (count === 0 && built === null) return;
      built ??= buildPlate(plane, onOpen);
      built.update(count);
    },
    dispose: () => built?.dispose(),
  };
}

function buildPlate(plane: HTMLElement, onOpen: () => void): PendingQuestions {
  const copy = messages().hud.mapQuestions;
  const plate = plane.ownerDocument.createElement('button');
  plate.type = 'button';
  plate.className = 'on-map-question-pending';
  plate.hidden = true;
  plate.innerHTML = '<span class="on-map-question-pending__label"></span><span class="on-tab__count"></span>';
  const label = plate.querySelector('.on-map-question-pending__label');
  const count = plate.querySelector('.on-tab__count');
  if (label !== null) label.textContent = copy.pending;
  plate.addEventListener('click', onOpen);
  slipColumn(plane).element.append(plate);
  let shown = 0;
  return {
    update(waiting) {
      if (waiting === shown) return;
      shown = waiting;
      setHidden(plate, waiting === 0);
      if (waiting === 0) return;
      if (count !== null) write(count, String(waiting));
      setAttribute(plate, 'aria-label', formatMessage(copy.pendingLabel, { count: waiting }));
    },
    dispose: () => plate.remove(),
  };
}
