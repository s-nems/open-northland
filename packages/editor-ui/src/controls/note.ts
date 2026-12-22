import { element, setHidden, write } from '@open-northland/ui/parts/dom';

/** A paragraph of `text`, a quiet note unless `className` says otherwise. */
export function noteLine(text: string, className = 'editor-note'): HTMLElement {
  const paragraph = element('p', className);
  write(paragraph, text);
  return paragraph;
}

/** The class of every note of a form, which a new edit clears. */
export const NOTE_CLASS = 'editor-fieldnote';

/** A line beside a control that says what the map refused, or how a typed value was taken. */
export interface Note {
  readonly element: HTMLElement;
  say(text: string): void;
  /** Watch `container`: the note goes once the focus leaves it, unless the leaving said it. */
  clearsOnLeaving(container: HTMLElement): void;
}

/** Take away what the notes under `root` say, as a form turns to another thing. */
export function clearNotes(root: HTMLElement): void {
  for (const note of root.querySelectorAll<HTMLElement>(`.${NOTE_CLASS}`)) setHidden(note, true);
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
