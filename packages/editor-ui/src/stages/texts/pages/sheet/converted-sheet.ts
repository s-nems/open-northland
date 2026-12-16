import {
  type AssetId,
  LANGUAGES,
  type Language,
  type SubMapId,
  textReadingOrder,
} from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import {
  type ConvertedMark,
  type ConvertedPage,
  convertedView,
  laidLike,
  type PageRow,
  type ParagraphCell,
  soleView,
} from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import { lowerConvertedBlock } from '@open-northland/map-format';
import { moveObject, viewObject, viewShows } from './map-rows.js';
import {
  type PageSheet,
  PENDING_KEY,
  type PendingObject,
  pendingRow,
  pictureRow,
  type RowTarget,
  rowList,
  type SheetObject,
  type SheetRowsDeps,
  slotPlace,
} from './rows.js';

/** What a block of a converted page the editor does not change says: what it is, what it does for the
 *  player, and how an author's own page does the same. */
function chipOf(
  deps: SheetRowsDeps,
  subMap: SubMapId | null,
  mark: Exclude<ConvertedMark, { kind: 'move' }>,
): Extract<SheetObject, { kind: 'chip' }> {
  const { marks } = deps.words.pages;
  const chip = (
    label: string,
    file: AssetId | null = null,
    nodes: readonly { readonly hx: number; readonly hy: number }[] = [],
  ) => ({
    kind: 'chip' as const,
    mark: mark.kind,
    label,
    explain: marks.explain[mark.kind],
    file,
    nodes,
  });
  switch (mark.kind) {
    case 'view': {
      // Each view by what it shows; one the book draws nothing for reads plainly.
      const views = mark.views.map((view) =>
        view.kind === 'empty' ? null : viewObject(deps, subMap, viewShows(deps, subMap, view)),
      );
      return chip(
        views.map((view) => view?.label ?? marks.view).join(marks.viewsJoiner),
        null,
        views.flatMap((view) => view?.nodes ?? []),
      );
    }
    case 'voice': {
      const name = mark.asset === null ? null : deps.files.name(mark.asset);
      return name === null || mark.asset === null
        ? chip(marks.voiceNone)
        : chip(formatMessage(marks.voice, { name }), mark.asset);
    }
  }
}

export function convertedSheet(
  row: PageRow,
  page: ConvertedPage,
  deps: SheetRowsDeps,
  pending: PendingObject | null,
): PageSheet {
  const { words, names } = deps;
  const own = words.pages;
  const view = convertedView(page, deps.required, deps.beside);
  const [lead, other] = view.languages;
  const absent = view.absent.map((language) => ({
    language,
    from: textReadingOrder(language).find((each) => (page.converted[each]?.length ?? 0) > 0) ?? null,
  }));
  const languages = { base: lead ?? null, beside: other ?? null };
  if (lead === undefined) {
    return {
      view: { rows: [], length: 0, editable: false, made: false, languages, note: null, absent },
      targets: new Map(),
      lead: null,
    };
  }
  const blocks = page.converted[lead] ?? [];
  const list = rowList();
  const targets = new Map<string, RowTarget>();
  const cell = (held: ParagraphCell | undefined) =>
    held === undefined ? null : { language: held.language, text: held.text, stale: null };
  const sources = { assets: deps.model.meta.assets, groups: scopeOf(deps.model, row.subMap).script.groups };
  for (const each of view.rows) {
    if (each.kind !== 'alone' && pending?.at === each.at) list.push(pendingRow(row, deps, lead, pending, []));
    const held = each.kind === 'alone' ? undefined : blocks[each.at];
    // The sheet reads where a voice plays, not which clip, so a voice stands as no block.
    const block = held === undefined ? null : lowerConvertedBlock(held, sources, undefined);
    switch (each.kind) {
      case 'paragraph': {
        const [held, beside] = each.cells;
        const key = `paragraph/${each.at}`;
        list.push({
          key,
          at: each.at,
          pending: false,
          kind: 'text',
          style: held.style,
          stated: null,
          align: held.align,
          color: held.color,
          base: cell(held),
          beside: cell(beside),
          speaker: null,
          block,
        });
        const cells: Partial<Record<Language, number>> = { [lead]: each.at };
        if (beside !== undefined) cells[beside.language] = beside.block;
        targets.set(key, { kind: 'converted', at: each.at, cells });
        break;
      }
      case 'alone': {
        const held = each.cell;
        const key = `alone/${held.language}/${held.block}`;
        list.push({
          key,
          at: null,
          pending: false,
          kind: 'text',
          style: held.style,
          stated: null,
          align: held.align,
          color: held.color,
          base: null,
          beside: cell(held),
          speaker: null,
          block: null,
        });
        targets.set(key, { kind: 'converted', at: null, cells: { [held.language]: held.block } });
        break;
      }
      case 'blank':
        list.blank(each.lines);
        break;
      case 'picture': {
        const key = `picture/${each.at}`;
        list.push(pictureRow(deps, key, each.at, each.asset, slotPlace(row, lead, each.at, false, null)));
        targets.set(key, { kind: 'file', at: each.at, adds: false, film: false });
        break;
      }
      case 'mark': {
        // A row of one view is a view of the sheet, as an editor page's is; a row of several stays a chip.
        const sole = soleView(held);
        if (sole !== null && sole.kind !== 'empty') {
          const key = `view/${each.at}`;
          const shown = viewObject(deps, row.subMap, viewShows(deps, row.subMap, sole));
          list.push({ key, at: each.at, pending: false, ...shown, block });
          targets.set(key, { kind: 'view', at: each.at, adds: false });
          break;
        }
        if (each.mark.kind === 'move') {
          const key = `move/${each.at}`;
          list.push({
            key,
            at: each.at,
            pending: false,
            ...moveObject(deps, row.subMap, each.mark.target),
            block,
          });
          targets.set(key, { kind: 'move', at: each.at, adds: false });
          break;
        }
        const key = `chip/${each.at}`;
        list.push({ key, at: each.at, pending: false, ...chipOf(deps, row.subMap, each.mark), block });
        targets.set(key, { kind: 'block', at: each.at });
        break;
      }
    }
  }
  if (pending !== null && pending.at >= blocks.length)
    list.push(pendingRow(row, deps, lead, { ...pending, at: blocks.length }, []));
  if (pending !== null) {
    const at = Math.min(pending.at, blocks.length);
    targets.set(
      PENDING_KEY,
      pending.kind === 'view' || pending.kind === 'move'
        ? { kind: pending.kind, at, adds: true }
        : { kind: 'file', at, adds: true, film: false },
    );
  }
  // A language laid out otherwise keeps its blocks as they are when the author adds, moves or removes one.
  const laid = new Set(laidLike(page, lead));
  const otherwise = LANGUAGES.filter(
    (language) => page.converted[language] !== undefined && !laid.has(language),
  );
  const note =
    otherwise.length === 0
      ? null
      : formatMessage(own.sheet.laidOtherwise, {
          languages: new Intl.ListFormat(deps.localeTag, { type: 'conjunction' }).format(
            otherwise.map((language) => names[language]),
          ),
        });
  return {
    view: { rows: list.rows, length: blocks.length, editable: true, made: false, languages, note, absent },
    targets,
    lead,
  };
}
