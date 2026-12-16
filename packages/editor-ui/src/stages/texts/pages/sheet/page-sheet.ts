import type { Language } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import type { PageRow } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import type { ParagraphRole, TextId } from '@open-northland/map-format';
import { placeKey } from '../../rows.js';
import { convertedSheet } from './converted-sheet.js';
import { viewBlock, viewObject, viewShows } from './map-rows.js';
import {
  filmRow,
  type PageSheet,
  PENDING_KEY,
  type PendingObject,
  pendingRow,
  pictureRow,
  type RowTarget,
  rowList,
  type SheetRowsDeps,
  slotPlace,
  voiceSlot,
} from './rows.js';

/** The rows of `row`'s page as the sheet shows them in the required language and the second one,
 *  with the object `pending` waits before. */
export function pageSheet(row: PageRow, deps: SheetRowsDeps, pending: PendingObject | null): PageSheet {
  const waits = pending !== null && pending.page === row.key ? pending : null;
  return 'layout' in row.page ? layoutSheet(row, deps, waits) : convertedSheet(row, row.page, deps, waits);
}

function layoutSheet(row: PageRow, deps: SheetRowsDeps, pending: PendingObject | null): PageSheet {
  const { required, beside, words, names } = deps;
  const layout = 'layout' in row.page ? row.page.layout : [];
  const shown = [required, ...(beside === null ? [] : [beside])];
  const list = rowList();
  const targets = new Map<string, RowTarget>();
  const seen = { picture: 0, film: 0, voice: 0, view: 0 };
  const texts = new Map<TextId, number>();
  const table = words.table;
  for (const [at, block] of layout.entries()) {
    if (pending?.at === at) list.push(pendingRow(row, deps, required, pending, shown));
    const place = (language: Language | null) => slotPlace(row, required, at, false, language);
    switch (block.kind) {
      case 'title':
      case 'body':
      case 'signature':
      case 'speech': {
        // A hand-made page may name one text twice: each block keeps its own row.
        const repeat = (texts.get(block.text) ?? 0) + 1;
        texts.set(block.text, repeat);
        const key = `text/${block.text}/${repeat}`;
        const wordsOf = (text: TextId) =>
          deps.texts.entryOf({ kind: 'record', subMap: row.subMap, text })?.words ?? {};
        const held = wordsOf(block.text);
        const named = block.kind === 'speech' ? wordsOf(block.speaker) : null;
        const stale =
          beside !== null &&
          held[beside] !== undefined &&
          deps.stale.isStale(
            placeKey({ kind: 'record', subMap: row.subMap, text: block.text }),
            beside,
            held[required],
          )
            ? { text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[required] }) }
            : null;
        const text = held[required] ?? '';
        const style = block.kind === 'title' ? 'title' : 'body';
        const { align, color } = block.kind === 'title' || block.kind === 'body' ? block : {};
        const who = named?.[required] ?? '';
        // The book reads a title by its style, and anything else by the role the page states.
        const role: ParagraphRole | null =
          block.kind === 'title'
            ? null
            : block.kind === 'speech'
              ? { role: 'speech', speaker: who }
              : { role: block.kind === 'signature' ? 'signature' : 'prose' };
        list.push({
          key,
          at,
          pending: false,
          kind: 'text',
          style,
          stated: block.kind === 'signature' || block.kind === 'speech' ? block.kind : 'plain',
          align: align ?? null,
          color: color ?? null,
          base: { language: required, text, stale: null },
          beside: beside === null ? null : { language: beside, text: held[beside] ?? '', stale },
          speaker:
            named === null ? null : { base: who, beside: beside === null ? null : (named[beside] ?? '') },
          block: {
            kind: 'text',
            style,
            text,
            ...(align === undefined ? {} : { align }),
            ...(color === undefined ? {} : { color }),
            ...role,
          },
        });
        targets.set(key, {
          kind: 'record',
          at,
          text: block.text,
          speaker: block.kind === 'speech' ? block.speaker : null,
        });
        break;
      }
      case 'picture': {
        const key = `picture/${++seen.picture}`;
        list.push(pictureRow(deps, key, at, block.asset, place(null)));
        targets.set(key, { kind: 'file', at, adds: false, film: false });
        break;
      }
      case 'film': {
        const key = `film/${++seen.film}`;
        list.push(filmRow(deps, key, at, block.asset, slotPlace(row, required, at, false, null, true)));
        targets.set(key, { kind: 'file', at, adds: false, film: true });
        break;
      }
      case 'voice': {
        const key = `voice/${++seen.voice}`;
        list.push({
          key,
          at,
          pending: false,
          kind: 'voice',
          slots: shown.map((language) =>
            voiceSlot(deps, language, block.assets[language] ?? null, place(language)),
          ),
          block: null,
        });
        targets.set(key, { kind: 'file', at, adds: false, film: false });
        break;
      }
      case 'view': {
        const key = `view/${++seen.view}`;
        const shows = viewShows(deps, row.subMap, block.shows);
        list.push({
          key,
          at,
          pending: false,
          ...viewObject(deps, row.subMap, shows),
          block: viewBlock(block.shows, scopeOf(deps.model, row.subMap).script.groups),
        });
        targets.set(key, { kind: 'view', at, adds: false });
        break;
      }
      case 'blank':
        list.blank(block.lines);
        break;
    }
  }
  if (pending !== null && pending.at >= layout.length)
    list.push(pendingRow(row, deps, required, { ...pending, at: layout.length }, shown));
  if (pending !== null)
    targets.set(
      PENDING_KEY,
      pending.kind === 'view'
        ? { kind: 'view', at: Math.min(pending.at, layout.length), adds: true }
        : {
            kind: 'file',
            at: Math.min(pending.at, layout.length),
            adds: true,
            film: pending.kind === 'film',
          },
    );
  return {
    view: {
      rows: list.rows,
      length: layout.length,
      editable: true,
      made: true,
      languages: { base: required, beside },
      note: null,
      absent: [],
    },
    targets,
    lead: required,
  };
}
