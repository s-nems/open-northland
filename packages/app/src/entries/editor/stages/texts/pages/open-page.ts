import type { Language } from '@open-northland/data';
import type { BlockAt } from '@open-northland/editor/texts';
import type { PageRow } from './rows.js';
import type { PageSheet, RowTarget } from './sheet/rows.js';
import type { SheetSide } from './sheet/sheet.js';

/** The open page and its sheet as last drawn, read by a row's key or a block's place. */
export interface OpenPage {
  row(): PageRow | undefined;
  sheet(): PageSheet | null;
  /** The language the open page's blocks are read in; null without one. */
  lead(): Language | null;
  /** The block at `at` of the open page, read in the language its blocks are. */
  blockAt(at: number): BlockAt | null;
  /** The target of row `key` of the open page. */
  targetOf(key: string): RowTarget | undefined;
  /** The block of row `key`; null for a row that holds none of the page's lead language. */
  whereOf(key: string): BlockAt | null;
  /** The key of the row of the open page whose target `is` picks; null for none. */
  keyWhere(is: (target: RowTarget) => boolean): string | null;
  /** The key of the row of block `at`, not one waiting before it; null for none. */
  keyAt(at: number): string | null;
  /** The kinds of the open page's blocks in the language they are read in. */
  kinds(): readonly string[];
  /** The language a side of the open page's sheet reads. */
  languageOf(side: SheetSide): Language | null;
}

export function openPage(current: () => PageRow | undefined, drawn: () => PageSheet | null): OpenPage {
  const lead = (): Language | null => drawn()?.lead ?? null;
  function blockAt(at: number): BlockAt | null {
    const row = current();
    const read = lead();
    return row === undefined || read === null ? null : { subMap: row.subMap, page: row.id, at, lead: read };
  }
  const targetOf = (key: string): RowTarget | undefined => drawn()?.targets.get(key);
  function keyWhere(is: (target: RowTarget) => boolean): string | null {
    for (const [key, target] of drawn()?.targets ?? []) if (is(target)) return key;
    return null;
  }
  const isPending = (target: RowTarget): boolean =>
    (target.kind === 'file' || target.kind === 'view' || target.kind === 'move') && target.adds;
  return {
    row: current,
    sheet: drawn,
    lead,
    blockAt,
    targetOf,
    whereOf(key) {
      const target = targetOf(key);
      return target === undefined || target.at === null ? null : blockAt(target.at);
    },
    keyWhere,
    keyAt: (at) => keyWhere((target) => target.at === at && !isPending(target)),
    kinds() {
      const held = current()?.page;
      const read = lead();
      if (held === undefined) return [];
      return ('layout' in held ? held.layout : read === null ? [] : (held.converted[read] ?? [])).map(
        (block) => block.kind,
      );
    },
    languageOf: (side) =>
      (side === 'base' ? drawn()?.view.languages.base : drawn()?.view.languages.beside) ?? null,
  };
}
