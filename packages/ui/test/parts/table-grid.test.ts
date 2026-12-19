// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { createTableGrid, type TableGrid } from '../../src/parts/table-grid.js';

interface Line {
  readonly key: string;
  readonly count: number;
  /** The key of the group line a member line stays under. */
  readonly group?: string;
}

function mount(empty?: string): TableGrid<Line, string> {
  const grid = createTableGrid<Line, string>({
    label: 'Lines',
    columns: [
      { id: 'key', label: 'Key', track: '1fr', text: (line) => line.key },
      {
        id: 'count',
        label: 'Count',
        track: '64px',
        numeric: true,
        opensDescending: true,
        text: (line) => String(line.count),
        compare: (a, b) => a.count - b.count,
      },
    ],
    keyOf: (line) => line.key,
    sort: { column: 'count', descending: true },
    under: (line) => line.group ?? null,
    ...(empty === undefined ? {} : { empty }),
  });
  document.body.append(grid.element);
  return grid;
}

const keys = (grid: TableGrid<Line, string>): string[] =>
  [...grid.element.querySelectorAll('.on-grid__row')].map(
    (row) => row.querySelector('.on-grid__td')?.textContent ?? '',
  );

afterEach(() => document.body.replaceChildren());

describe('table grid', () => {
  it('keeps its row order while figures change, and sorts again on a head press or a thaw', () => {
    const grid = mount();
    grid.update([
      { key: 'axe', count: 1 },
      { key: 'bow', count: 5 },
    ]);
    expect(keys(grid)).toEqual(['bow', 'axe']);
    const grown = [
      { key: 'axe', count: 9 },
      { key: 'bow', count: 5 },
    ];
    grid.update(grown);
    expect(keys(grid)).toEqual(['bow', 'axe']);
    grid.thaw();
    grid.update(grown);
    expect(keys(grid)).toEqual(['axe', 'bow']);
    grid.element.querySelector<HTMLElement>('button.on-grid__th')?.click();
    expect(keys(grid)).toEqual(['bow', 'axe']);
    expect(grid.sort()).toEqual({ column: 'count', descending: false });
  });

  it('puts a member that appears right under its group, not at the end', () => {
    const grid = mount();
    const groups = [
      { key: 'bow', count: 5 },
      { key: 'axe', count: 1 },
    ];
    grid.update(groups);
    grid.update([...groups, { key: 'bow in mail', count: 5, group: 'bow' }]);
    expect(keys(grid)).toEqual(['bow', 'bow in mail', 'axe']);
  });

  it('says an empty table is empty under its head, until it has a row', () => {
    const grid = mount('Nothing yet.');
    const note = (): HTMLElement | null => grid.element.querySelector<HTMLElement>('.on-grid__empty');
    grid.update([]);
    expect(note()?.textContent).toBe('Nothing yet.');
    expect(note()?.hidden).toBe(false);
    grid.update([{ key: 'axe', count: 1 }]);
    expect(note()?.hidden).toBe(true);
    expect(mount().element.querySelector('.on-grid__empty')).toBeNull();
  });
});
