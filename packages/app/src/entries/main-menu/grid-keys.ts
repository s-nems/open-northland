/** Cards in the first rendered row: how far the Up and Down keys move. */
function gridColumns(cards: readonly HTMLElement[]): number {
  const top = cards[0]?.offsetTop;
  const nextRow = cards.findIndex((card) => card.offsetTop !== top);
  return Math.max(1, nextRow === -1 ? cards.length : nextRow);
}

/** The place among `count` cards a key moves the choice at `at` to; Up in the first row and Down in the last
 *  stay. Null for a key that moves nothing. `cards` are the rendered ones, which show how many stand in a row. */
export function gridStep(
  key: string,
  at: number,
  cards: readonly HTMLElement[],
  count: number,
): number | null {
  const columns = gridColumns(cards);
  const row = (place: number): number => Math.floor(place / columns);
  const steps: Readonly<Record<string, number>> = {
    ArrowRight: at + 1,
    ArrowLeft: at - 1,
    ArrowDown: row(at) === row(count - 1) ? at : at + columns,
    ArrowUp: row(at) === 0 ? at : at - columns,
    Home: 0,
    End: count - 1,
  };
  const next = steps[key];
  return next === undefined || count === 0 ? null : Math.min(count - 1, Math.max(0, next));
}
