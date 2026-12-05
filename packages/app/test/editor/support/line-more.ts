const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));

/** The entries of the open „Więcej” menu, each by its label. */
function moreRows(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>('.editor-slot-menu:not([hidden]) .editor-choices__entry'),
  ];
}

/** Open the „Więcej” menu of line `line`, as `actions:3`, and give its entries' labels. */
export function moreEntries(line: string): string[] {
  const button = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
    (node) => node.dataset.focus === `${line}:more`,
  );
  if (button === undefined) throw new Error(`no menu on ${line}`);
  click(button);
  return moreRows().map((row) => row.querySelector('span')?.textContent ?? '');
}

/** Open the „Więcej” menu of line `line` and pick its entry whose label is `label` or matches it. */
export function pickMore(line: string, label: string | RegExp): void {
  const at = moreEntries(line).findIndex((each) =>
    typeof label === 'string' ? each === label : label.test(each),
  );
  const row = moreRows()[at];
  if (row === undefined) throw new Error(`no entry ${label} on ${line}`);
  click(row);
}
