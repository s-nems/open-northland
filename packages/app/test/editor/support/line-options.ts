const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));

const openRows = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>(
    '.editor-line-options:not([hidden]) .editor-line-options__row',
  ),
];

/** Open the options of line `line`, as `actions:3`, and give each entry's name and the note under it,
 *  „name: note”. */
export function lineOptions(line: string): string[] {
  const button = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
    (node) => node.dataset.focus === `${line}:options`,
  );
  if (button === undefined) throw new Error(`no options on ${line}`);
  click(button);
  return openRows().map(
    (row) => `${row.querySelector('strong')?.textContent}: ${row.querySelector('small')?.textContent}`,
  );
}

/** Open the options of line `line` and pick the entry named `name`, or whose „name: note” matches. */
export function pickOption(line: string, name: string | RegExp): void {
  const at = lineOptions(line).findIndex((each) =>
    typeof name === 'string' ? each.startsWith(`${name}: `) : name.test(each),
  );
  const row = openRows()[at];
  if (row === undefined) throw new Error(`no option ${name} on ${line}`);
  click(row);
}
