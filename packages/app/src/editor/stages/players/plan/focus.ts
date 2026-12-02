import { createFlash } from '../../../controls/flash.js';
import { lineKey } from '../../../rule-lines/line-view.js';
import type { LineList } from '../../../rule-lines/lines.js';
import { SWITCH_CONTROL_KEYS } from './switches.js';

/** The field of a soldiers' task that holds its bounds. */
const SOLDIERS_FIELD = 'soldiers';

/** The key of the control a plan field's path names: a line's slot, or the soldiers' post. */
function pathKey(path: readonly (string | number)[]): string {
  const [list, index, ...field] = path;
  if (list === 'idleArea') return SWITCH_CONTROL_KEYS.post;
  const shown = list === 'tasks' ? 'actions' : 'conditions';
  // A soldiers' task's bounds lie in its `soldiers`, and its line names them by themselves.
  const named = field[0] === SOLDIERS_FIELD ? field.slice(1) : field;
  return lineKey(shown, Number(index), `slot:${named.join('.')}`);
}

export interface PlanFocusDeps {
  readonly find: (selector: string) => HTMLElement | null;
  readonly reveal: (node: HTMLElement) => void;
}

export interface PlanFocus {
  /** Open the tab of the control of `key`, bring the control into view and give it the keyboard;
   *  whether the plan shows one. */
  control(key: string): boolean;
  /** Put the keyboard on line `at` of `list`, with `unfilledFirst` on the first slot it has yet to fill;
   *  the line, null while the plan lacks it. */
  line(list: LineList, at: number, unfilledFirst?: boolean): HTMLElement | null;
  /** Open the tab of the line of `key` and put the keyboard on its first control; the line, null while
   *  the plan lacks it. */
  lineKey(key: string): HTMLElement | null;
  /** Land on the field `path` names, coming from afar, and outline its line, or the control outside a
   *  line, for a moment. */
  path(path: readonly (string | number)[]): void;
  jump(list: LineList, at: number): void;
  dispose(): void;
}

export function createPlanFocus(deps: PlanFocusDeps): PlanFocus {
  const { find, reveal } = deps;
  /** Outlines the line a jump from afar lands on, so a mouse user sees it while it was in view. */
  const lit = createFlash();

  function focusControl(key: string): boolean {
    const control = find(`[data-focus="${CSS.escape(key)}"]`) ?? find(`[data-key="${CSS.escape(key)}"]`);
    if (control === null) return false;
    reveal(control);
    if (control.closest('[hidden]') !== null) return false;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  }
  function focusLine(list: LineList, at: number, unfilledFirst = false): HTMLElement | null {
    return focusLineKey(lineKey(list, at, 'line'), unfilledFirst);
  }
  function focusLineKey(key: string, unfilledFirst = false): HTMLElement | null {
    const line = find(`[data-line="${CSS.escape(key)}"]`);
    const first =
      (unfilledFirst ? line?.querySelector<HTMLElement>('[data-focus][data-empty]') : null) ??
      line?.querySelector<HTMLElement>('[data-focus]');
    if (line === null || first === null || first === undefined) return null;
    reveal(line);
    first.focus({ preventScroll: true });
    line.scrollIntoView({ block: 'nearest' });
    return line;
  }
  function focusPath(path: readonly (string | number)[]): void {
    const [list, index] = path;
    if (focusControl(pathKey(path))) {
      const landed = document.activeElement;
      lit.show(landed instanceof HTMLElement ? (landed.closest<HTMLElement>('[data-line]') ?? landed) : null);
    } else if (typeof index === 'number')
      lit.show(focusLine(list === 'tasks' ? 'actions' : 'conditions', index));
  }

  return {
    control: focusControl,
    line: focusLine,
    lineKey: (key) => focusLineKey(key),
    path: focusPath,
    jump(list, at) {
      lit.show(focusLine(list, at));
    },
    dispose() {
      lit.dispose();
    },
  };
}
