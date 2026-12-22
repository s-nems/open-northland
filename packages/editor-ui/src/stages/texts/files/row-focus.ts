/**
 * Run `draw`, which lays the rows of `body` anew, and hand the keyboard back to the row, the field with
 * what was marked in it, or the button it was on. Where that one went, as a cancelled film's row does,
 * `fallback` takes it.
 */
export function keepingRowFocus(body: HTMLElement, fallback: HTMLElement, draw: () => void): void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !body.contains(focused)) {
    draw();
    return;
  }
  const { asset, refused, subtitles } = focused.closest('tr')?.dataset ?? {};
  const { language, action } = focused.dataset;
  const place =
    focused instanceof HTMLButtonElement
      ? {
          cell: focused.closest('td')?.cellIndex ?? -1,
          index: [...(focused.parentElement?.children ?? [])].indexOf(focused),
        }
      : null;
  const marked =
    focused instanceof HTMLInputElement ? { from: focused.selectionStart, to: focused.selectionEnd } : null;
  draw();
  if (marked !== null && focused instanceof HTMLInputElement && body.contains(focused)) {
    if (document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
      if (marked.from !== null && marked.to !== null) focused.setSelectionRange(marked.from, marked.to);
    }
  } else if (refused !== undefined) {
    body.querySelector<HTMLElement>(`tr[data-refused="${refused}"] button`)?.focus();
  } else if (asset !== undefined) {
    const row = body.querySelector<HTMLTableRowElement>(`tr[data-asset="${asset}"]`);
    if (place === null) row?.focus();
    else row?.cells[place.cell]?.querySelectorAll('button')[place.index]?.focus();
  } else if (subtitles !== undefined) {
    const own = `tr[data-subtitles="${subtitles}"] button[data-language="${language}"]`;
    // Subtitles taken off take „Usuń” along, and „Dodaj napisy” stands in its language's place.
    const control =
      body.querySelector<HTMLElement>(`${own}[data-action="${action}"]`) ??
      body.querySelector<HTMLElement>(own);
    control?.focus({ preventScroll: true });
  } else if (body.contains(focused)) focused.focus({ preventScroll: true });
  if (!body.contains(document.activeElement)) fallback.focus({ preventScroll: true });
}
