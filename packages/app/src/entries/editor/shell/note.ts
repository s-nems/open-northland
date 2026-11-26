import { element, setHidden, write } from '../../../hud/dom/parts/dom.js';

/** The class of every note of a form, which a new edit clears. */
export const NOTE_CLASS = 'editor-fieldnote';

/** A line beside a control that says what the map refused, or how a typed value was taken. */
export interface Note {
  readonly element: HTMLElement;
  say(text: string): void;
  /** Watch `container`: the note goes once the focus leaves it, unless the leaving said it. */
  clearsOnLeaving(container: HTMLElement): void;
}

/** A note; one that `reserves` keeps its line while silent, so what it says later shifts nothing. */
export function createNote(reserves = false): Note {
  const line = element('p', reserves ? `${NOTE_CLASS} ${NOTE_CLASS}--reserved` : NOTE_CLASS);
  line.setAttribute('role', 'status');
  line.hidden = true;
  // A field that commits as the focus leaves it says its note in that same task; that note stays.
  let fresh = false;
  return {
    element: line,
    say(text) {
      write(line, text);
      setHidden(line, false);
      fresh = true;
      setTimeout(() => {
        fresh = false;
      });
    },
    clearsOnLeaving(container) {
      container.addEventListener('focusout', (event) => {
        const next = event.relatedTarget;
        if (!fresh && !(next instanceof Node && container.contains(next))) setHidden(line, true);
      });
    },
  };
}
