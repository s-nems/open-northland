import type { FieldTyping } from './keys.js';

/** The input types a map's text or number is typed into; a search or a tool's setting is not the map. */
const MAP_FIELD_TYPES: ReadonlySet<string> = new Set(['text', 'number']);

/** Whether `field` takes a text or a number of the map: no search, and no field marked
 *  `data-tool-setting`, which sets a tool. */
function editsTheMap(field: Element | null): boolean {
  if (field instanceof HTMLTextAreaElement) return true;
  return (
    field instanceof HTMLInputElement &&
    MAP_FIELD_TYPES.has(field.type) &&
    field.dataset.toolSetting === undefined
  );
}

/** The events after which the focused field may hold typing, or may have given it to the map. */
const TURNING_EVENTS = ['input', 'change', 'focusin', 'focusout', 'keydown'] as const;

/**
 * Tells `onChange` whether the field that holds the keyboard holds typing of the map it has not
 * committed (`typing`): every stage commits on Enter or when the field loses the keyboard, so typing
 * stays only in the focused field. Read in a task after the event, so the field's own handler ran
 * first: a browser runs a listener's microtasks before the next listener, so a microtask would not do.
 */
export function followFieldEdit(
  root: Window,
  typing: FieldTyping,
  onChange: (pending: boolean) => void,
  signal: AbortSignal,
): void {
  let pending = false;
  let reading = false;
  const read = (): void => {
    reading = false;
    const field = document.activeElement;
    const now = editsTheMap(field) && typing(field);
    if (now === pending) return;
    pending = now;
    onChange(now);
  };
  const later = (): void => {
    if (reading) return;
    reading = true;
    setTimeout(read, 0);
  };
  for (const type of TURNING_EVENTS) root.addEventListener(type, later, { capture: true, signal });
}
