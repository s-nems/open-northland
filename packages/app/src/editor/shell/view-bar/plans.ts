import type { Seat } from '@open-northland/data';
import { button, element, setAttribute, setStyleVar, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { createPopover, type Popover } from '../../controls/popover.js';
import { cssColour } from '../seat-ink.js';
import { PLANS_GLYPH } from './glyphs.js';

/** A computer seat the list offers: its number, how it is named and its colour on the map. */
export interface PlanSeat {
  readonly seat: Seat;
  readonly label: string;
  readonly colour: number;
}

export interface PlanSeatsDeps {
  readonly words: EditorMessages['shell']['plans'];
  /** The editor's frame, which the list keeps inside. */
  readonly frame: HTMLElement;
  /** The seats that hold a plan now, in seat order. */
  readonly seats: () => readonly PlanSeat[];
  /** The seats picked changed. */
  readonly changed: () => void;
  /** Put the toggle on the view bar; what it gives shows or hides it there. */
  readonly place: (control: HTMLButtonElement) => (shown: boolean) => void;
}

/** „Plany komputera” on the view bar: which seats' plans the Reguły stage draws on the map. */
export interface PlanSeats {
  readonly control: HTMLButtonElement;
  readonly list: Popover;
  /** The seats picked; a seat that holds no plan any more stays picked and draws nothing. */
  picked(): ReadonlySet<Seat>;
  /** The seats' plans changed, as an edit or an undo changes them: the toggle reads them again. */
  seatsChanged(): void;
  setShown(shown: boolean): void;
  dispose(): void;
}

/**
 * „Plany komputera”: a toggle on the view bar whose list switches each computer seat's plan on the map,
 * all off at first. What is picked is the session's view, never a step and never saved; the toggle is
 * pressed while any seat that holds a plan is picked.
 */
export function createPlanSeats(deps: PlanSeatsDeps): PlanSeats {
  const { words } = deps;
  const control = button('on-button editor-viewbar__layer editor-viewbar__plans', PLANS_GLYPH);
  control.setAttribute('aria-label', words.name);
  control.setAttribute('aria-haspopup', 'dialog');
  setTip(control, `${words.name}\n${words.tip}`);
  const list = createPopover(deps.frame, control, 'editor-viewbar__list', words.title, { host: deps.frame });
  const picked = new Set<Seat>();
  let shownNow = false;

  const showPressed = (): void => {
    const any = picked.size > 0 && deps.seats().some((each) => picked.has(each.seat));
    setAttribute(control, 'aria-pressed', String(any));
  };
  const drawRows = (): void => {
    const seats = deps.seats();
    if (seats.length === 0) {
      const none = element('p', 'editor-note');
      write(none, words.none);
      list.body.replaceChildren(none);
      return;
    }
    list.body.replaceChildren(
      ...seats.map((each) => {
        const row = button('editor-viewbar__row');
        setAttribute(row, 'aria-pressed', String(picked.has(each.seat)));
        const sign = element('i', 'editor-viewbar__seat');
        sign.setAttribute('aria-hidden', 'true');
        setStyleVar(sign, '--editor-plan-seat', cssColour(each.colour));
        const name = element('span', 'editor-viewbar__name');
        write(name, each.label);
        row.append(sign, name);
        row.addEventListener('click', () => {
          if (picked.has(each.seat)) picked.delete(each.seat);
          else picked.add(each.seat);
          setAttribute(row, 'aria-pressed', String(picked.has(each.seat)));
          showPressed();
          deps.changed();
        });
        return row;
      }),
    );
  };
  // Before the list opens, so it lists the seats as they stand.
  control.addEventListener('click', () => {
    if (!list.open) drawRows();
  });
  setAttribute(control, 'aria-pressed', 'false');
  const show = deps.place(control);

  return {
    control,
    list,
    picked: () => picked,
    seatsChanged() {
      // A hidden toggle reads them as it shows.
      if (shownNow) showPressed();
    },
    setShown(shown) {
      shownNow = shown;
      if (!shown) list.close();
      else showPressed();
      show(shown);
    },
    dispose: () => list.dispose(),
  };
}
