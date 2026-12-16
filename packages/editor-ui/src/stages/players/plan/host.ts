import type { Seat } from '@open-northland/data';
import type { SeatDetail } from '../detail.js';

/** The selected player's detail as „Przebieg” holds it in its pane, to edit a seat's plan there. */
export interface PlanHost {
  readonly element: HTMLElement;
  /** Put the detail back in its column. */
  home(): void;
  /** Select `seat` on the field `path` of its plan names, lit; for null on a tab of the plan's lines. */
  show(seat: Seat, path: readonly (string | number)[] | null): void;
  /** A popover or dialog of the detail is open, whose Esc the shell answers. */
  popover(): boolean;
  /** The seat the detail shows, null while it shows none. */
  seat(): Seat | null;
  /** Tell `changed` each time the stage drew the detail anew. */
  listen(changed: () => void): void;
  /** The stage drew the detail anew, which may show another seat or none. */
  drawn(): void;
}

export interface PlanHostDeps {
  readonly detail: Pick<SeatDetail, 'element' | 'openPlanLines'>;
  /** The column the detail stands in at home, first. */
  readonly side: HTMLElement;
  /** Open `seat`'s plan, the keyboard on the field `path` names, lit. */
  readonly openPlan: (seat: Seat, path: readonly (string | number)[]) => void;
  /** Select `seat` and draw the stage, the keyboard left where it is. */
  readonly select: (seat: Seat) => void;
  readonly popover: () => boolean;
  /** The seat the stage selects, whose detail shows; null for none. */
  readonly selected: () => Seat | null;
}

/** The Gracze stage's one detail lent to „Przebieg”: the same editor, its edits the stage's steps. */
export function createPlanHost(deps: PlanHostDeps): PlanHost {
  const { detail } = deps;
  let changed: (() => void) | null = null;
  return {
    element: detail.element,
    home: () => deps.side.prepend(detail.element),
    show(seat, path) {
      if (path !== null) {
        deps.openPlan(seat, path);
        return;
      }
      detail.openPlanLines();
      deps.select(seat);
    },
    popover: deps.popover,
    seat: deps.selected,
    listen(next) {
      changed = next;
    },
    drawn: () => changed?.(),
  };
}
