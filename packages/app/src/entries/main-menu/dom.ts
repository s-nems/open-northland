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

const TEXT_FIELD_TYPES: ReadonlySet<string> = new Set(['text', 'search', 'password']);

/** Whether `target` is a text field holding text: Esc there is the field's own, never the screen's. */
export function holdsText(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && TEXT_FIELD_TYPES.has(target.type) && target.value !== '';
}
