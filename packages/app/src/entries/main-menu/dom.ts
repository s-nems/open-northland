export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** A button that does `action`, which hears nothing of the click. */
export function textButton(className: string, text: string, action: () => void): HTMLButtonElement {
  const button = node('button', className, text);
  button.type = 'button';
  button.addEventListener('click', () => action());
  return button;
}

const TEXT_FIELD_TYPES: ReadonlySet<string> = new Set(['text', 'search', 'password']);

/** Whether `target` is a text field holding text: Esc there is the field's own, never the screen's. */
export function holdsText(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && TEXT_FIELD_TYPES.has(target.type) && target.value !== '';
}

/** Keeps the keys of a modal from the menu below it, and calls `back` for Escape, with what the key was pressed
 *  in, and for a way back the browser asks for by other means, such as a gamepad's. */
export function onWayBack(dialog: HTMLDialogElement, back: (from: EventTarget | null) => void): void {
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    // Left to the browser, the key would close the dialog from wherever in it the player is.
    event.preventDefault();
    back(event.target);
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    back(null);
  });
}
