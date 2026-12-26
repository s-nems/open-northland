/** How the cards of a list are found: each card, what tells it from the others, and its buttons. */
export interface CardList {
  readonly cards: string;
  readonly keyOf: (card: HTMLElement) => string | undefined;
  readonly buttons: string;
}

/**
 * Runs `draw`, which draws the cards of `list` anew, and keeps the keyboard where it was among them: on the
 * same button of the same card, on the card now in the place of one that went, or on `fallback` where no
 * card is left. A keyboard elsewhere stays where it is.
 */
export function keepingCardFocus(
  list: HTMLElement,
  { cards, keyOf, buttons }: CardList,
  fallback: HTMLElement,
  draw: () => void,
): void {
  const active = document.activeElement;
  const shown = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(cards)];
  const buttonsOf = (card: HTMLElement | undefined): HTMLElement[] =>
    card === undefined ? [] : [...card.querySelectorAll<HTMLElement>(buttons)];
  const before = shown();
  const place = before.findIndex((card) => card.contains(active));
  const held = before[place];
  const at = buttonsOf(held).findIndex((button) => button === active);
  draw();
  if (held === undefined) return;
  const key = keyOf(held);
  const after = shown();
  const same = key === undefined ? undefined : after.find((card) => keyOf(card) === key);
  const now = buttonsOf(same ?? after[Math.min(place, after.length - 1)]);
  (now[at] ?? now[0] ?? fallback).focus();
}
