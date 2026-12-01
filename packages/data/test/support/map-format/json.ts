/** The longest line a list of plain values is written on before it takes a line per entry. */
const LINE_WIDTH = 100;
const INDENT = '  ';

/**
 * `value` as JSON a reviewer reads in a diff: an object's members and a list's entries one to a line,
 * indented, a list of plain values on as few lines as fit; typed arrays as lists, members that are
 * undefined left out, and with `sorted` every object's keys in order.
 */
export function formatJson(value: unknown, sorted = false): string {
  return `${written(value, '', sorted)}\n`;
}

const isPlain = (value: unknown): boolean => value === null || typeof value !== 'object';

function written(value: unknown, indent: string, sorted: boolean): string {
  const inner = `${indent}${INDENT}`;
  const list = ArrayBuffer.isView(value) ? Array.from(value as unknown as ArrayLike<unknown>) : value;
  if (Array.isArray(list)) {
    if (list.length === 0) return '[]';
    if (list.every(isPlain))
      return filled(
        list.map((entry) => JSON.stringify(entry)),
        indent,
      );
    return `[\n${list.map((entry) => `${inner}${written(entry, inner, sorted)}`).join(',\n')}\n${indent}]`;
  }
  if (isPlain(list)) return JSON.stringify(list) ?? 'null';
  const members = Object.entries(list as object).filter(([, entry]) => entry !== undefined);
  if (sorted) members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (members.length === 0) return '{}';
  const lines = members.map(
    ([key, entry]) => `${inner}${JSON.stringify(key)}: ${written(entry, inner, sorted)}`,
  );
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

/** Plain values on one line while it fits, else on lines filled up to the width. */
function filled(values: readonly string[], indent: string): string {
  const line = `[${values.join(', ')}]`;
  if (indent.length + line.length <= LINE_WIDTH) return line;
  const inner = `${indent}${INDENT}`;
  const lines: string[] = [];
  let current = '';
  for (const value of values) {
    if (current !== '' && inner.length + current.length + value.length + 1 > LINE_WIDTH) {
      lines.push(current);
      current = '';
    }
    current = current === '' ? value : `${current}, ${value}`;
  }
  lines.push(current);
  return `[\n${lines.map((each) => `${inner}${each}`).join(',\n')}\n${indent}]`;
}
