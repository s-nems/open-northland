import { onTestFinished } from 'vitest';

/** The segment labelled `choice` in the lobby's advanced window's strip named `rule`. */
export function stripChoice(rule: string, choice: string): HTMLButtonElement | undefined {
  const strip = [...document.querySelectorAll('.main-menu__advanced [role="group"]')].find(
    (group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent === rule,
  );
  return [...(strip?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (button) => button.textContent === choice,
  );
}

/** The advanced window's button named `label`, by its text or, for an icon button, its label. */
export function windowButton(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('.main-menu__advanced button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent) === label,
  );
}

/** Puts `clipboard` in the page's place for the test. */
export function stubClipboard(clipboard: Partial<Pick<Clipboard, 'writeText' | 'readText'>>): void {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });
}

/** Lets a clipboard's answer land. */
export const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
