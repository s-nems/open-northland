import type { Language } from '@open-northland/data';
import { type AssetId, isPictureAsset } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import {
  addParagraph,
  joinParagraph,
  type MapTextEntry,
  type MapTexts,
  moveRowTo,
  removeRows,
  setBlockPicture,
  setBlockVoice,
  setConvertedText,
  setGapBefore,
  swapRows,
  type TextEdit,
  writeParagraphs,
} from '@open-northland/editor/texts';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { PageFiles } from '../files/panel.js';
import type { PageSlotPlace } from '../files/session.js';
import type { PageEditorEvents } from './editor.js';
import type { OpenPage } from './open-page.js';
import { PENDING_KEY, type PendingObject, slotPlace } from './sheet/rows.js';
import type { Sheet } from './sheet/sheet.js';

/** Paragraphs part where a text holds a line with no words. */
const EMPTY_LINES = /\n\s*\n/u;

/** A picture, a recording or a map view the toolbar added, waiting for its file or what it shows;
 *  `uploading` names the slot a file converts for, its language or null for the picture. */
export type WaitingObject = PendingObject & { readonly uploading?: { readonly language: Language | null } };

export interface SheetEditsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly texts: MapTexts;
  readonly files: PageFiles;
  readonly page: OpenPage;
  /** The sheet the author types into. */
  readonly sheet: () => Sheet;
  /** Put `edit` in place as one undo step; false for none. */
  readonly commit: (edit: TextEdit | null) => boolean;
  /** Write a text of a page in `language`, as every text of the stage is written. */
  readonly commitText: (entry: MapTextEntry, language: Language, value: string) => void;
  readonly toast: (text: string) => void;
  /** Puts the caret in the row of block `at`, or the keyboard on its object. */
  readonly land: (at: number, caret?: number | 'end') => boolean;
  readonly pending: () => WaitingObject | null;
  readonly wait: (next: WaitingObject | null) => void;
  /** Draw the tab from the map as it stands. */
  readonly show: () => void;
  readonly focusList: () => void;
}

/** The edits the open page's sheet asks for, each one undo step. */
export type SheetEdits = Omit<
  PageEditorEvents['sheet'],
  'view' | 'moveView' | 'pickPlace' | 'toggle' | 'openFile' | 'showOnMap' | 'openRule' | 'leave'
>;

export interface PageSheetEdits {
  readonly events: SheetEdits;
  /** Writes the words of row `key` in `language`. */
  writeText(key: string, language: Language, value: string): void;
}

/** The open page's words, rows and files as its sheet edits them, through the texts model. */
export function createSheetEdits(deps: SheetEditsDeps): PageSheetEdits {
  const { words, model, texts, page, commit } = deps;

  /** Where a slot of row `key` uploads into. */
  const placeOf = (key: string, language: Language | null): PageSlotPlace | null => {
    const row = page.row();
    const target = page.targetOf(key);
    const lead = page.lead();
    if (row === undefined || target?.kind !== 'file' || lead === null) return null;
    return slotPlace(row, lead, target.at, target.adds, language);
  };
  /** A new empty paragraph before block `at`, the caret in it. */
  const addAt = (at: number): void => {
    const where = page.blockAt(at);
    if (where === null) return;
    if (commit(addParagraph(model, where))) deps.land(at);
    else deps.toast(words.shell.noFreeId);
  };

  /** The recording a slot of row `key` gives up stops playing. */
  function stopPlaying(key: string, language: Language | null = null, next: AssetId | null = null): void {
    const where = page.whereOf(key);
    const held = page.row()?.page;
    if (where === null || held === undefined || !('layout' in held)) return;
    const block = held.layout[where.at];
    const assets =
      block?.kind === 'voice'
        ? language === null
          ? Object.values(block.assets)
          : [block.assets[language]]
        : [];
    const playing = deps.files.media.current;
    if (playing !== null && assets.includes(playing) && playing !== next) deps.files.media.stop();
  }

  /** Writes the words of row `key` in `language`. */
  function writeText(key: string, language: Language, value: string): void {
    const row = page.row();
    const target = page.targetOf(key);
    if (row === undefined || target === undefined) return;
    if (target.kind === 'record') {
      const entry: MapTextEntry | undefined = texts.entryOf({
        kind: 'record',
        subMap: row.subMap,
        text: target.text,
      });
      if (entry !== undefined) deps.commitText(entry, language, value);
      return;
    }
    if (target.kind !== 'converted') return;
    const block = target.cells[language];
    if (block === undefined) return;
    const edit = setConvertedText(model, row.subMap, row.id, language, block, value);
    if (edit === null || edit === 'emptyLine') return;
    commit(edit);
  }

  const events: SheetEdits = {
    write(key, side, value, gone) {
      const sheet = page.sheet();
      const language = page.languageOf(side);
      const where = page.whereOf(key);
      const held = sheet?.view.rows.find((each) => each.key === key);
      if (language === null || held === undefined) return;
      const parts = value
        .split(EMPTY_LINES)
        .map((part) => part.trim())
        .filter((part) => part !== '');
      if (side === 'beside' || where === null) {
        writeText(key, language, parts.join('\n'));
        return;
      }
      // A paragraph left without words takes no room in the book, so it goes; the page's last
      // row stays, for the author to write on.
      const body = held.kind === 'text' && held.style === 'body';
      const last = sheet?.view.rows.at(-1)?.key === key;
      if (gone && body && parts.length === 0 && !last) commit(removeRows(model, where, [where.at]));
      else if (held.kind === 'text' && (held.base?.text ?? '') === (parts[0] ?? '') && parts.length < 2)
        return;
      else if (parts.length > 1) commit(writeParagraphs(model, where, parts));
      else writeText(key, language, parts[0] ?? '');
    },
    speaker(key, side, name) {
      const row = page.row();
      const target = page.targetOf(key);
      const language = page.languageOf(side);
      if (row === undefined || target?.kind !== 'record' || target.speaker === null || language === null)
        return;
      const entry = texts.entryOf({ kind: 'record', subMap: row.subMap, text: target.speaker });
      if (entry !== undefined) deps.commitText(entry, language, name);
    },
    paragraphs(key, texts, caret) {
      const where = page.whereOf(key);
      if (where === null) return;
      if (!commit(writeParagraphs(model, where, texts))) {
        deps.toast(words.shell.noFreeId);
        return;
      }
      // Each new paragraph stands after its gap, two blocks on.
      const PER_PARAGRAPH = 2;
      deps.land(where.at + PER_PARAGRAPH * (texts.length - 1), caret);
    },
    join(key, text, caret) {
      const sheet = page.sheet();
      const where = page.whereOf(key);
      const at = sheet?.view.rows.findIndex((each) => each.key === key) ?? -1;
      const above = sheet?.view.rows[at - 1];
      if (where === null || above === undefined || above.at === null) return;
      const joined = joinParagraph(model, where, text);
      if (joined === 'tooLong') deps.toast(words.texts.map.joinTooLong);
      else if (commit(joined)) deps.land(above.at, caret);
    },
    gap(key, lines) {
      const where = page.whereOf(key);
      if (where === null) return;
      const held = page.kinds();
      let from = where.at;
      while (held[from - 1] === 'blank') from--;
      if (commit(setGapBefore(model, where, lines))) deps.land(from + (lines > 0 ? 1 : 0), 0);
    },
    move(key, by) {
      const where = page.whereOf(key);
      if (where === null) return;
      const held = page.kinds();
      /** The first block of the row at `at` with the empty lines before it. */
      const startOf = (at: number): number => {
        let from = at;
        while (held[from - 1] === 'blank') from--;
        return from;
      };
      let other = where.at + by;
      while (held[other] === 'blank') other += by;
      // The row lands where its neighbour's stood, each with its own empty lines.
      const to =
        by < 0 ? startOf(other) + where.at - startOf(where.at) : where.at + other - startOf(other) + 1;
      if (commit(swapRows(model, where, by))) deps.land(to);
    },
    moveTo(key, before) {
      const where = page.whereOf(key);
      const to = before === null ? (page.sheet()?.view.length ?? 0) : (page.targetOf(before)?.at ?? null);
      if (where === null || to === null) return;
      if (commit(moveRowTo(model, where, to))) deps.sheet().focus(key);
    },
    remove(keys) {
      if (keys.includes(PENDING_KEY)) {
        const at = deps.pending()?.at ?? 0;
        deps.wait(null);
        deps.show();
        if (!deps.land(at)) deps.land(at - 1);
        return;
      }
      const row = page.row();
      const lead = page.lead();
      const ats = keys.flatMap((key) => page.targetOf(key)?.at ?? []);
      const [first] = [...ats].sort((a, b) => a - b);
      if (row === undefined || lead === null || first === undefined) return;
      for (const key of keys) if (page.targetOf(key)?.kind === 'file') stopPlaying(key);
      if (!commit(removeRows(model, { subMap: row.subMap, page: row.id, lead }, ats))) return;
      const rows = page.sheet()?.view.rows;
      const next = rows?.find((each) => each.at !== null && each.at >= first - 1);
      const landed = next ?? rows?.at(-1);
      if (landed === undefined || !deps.sheet().focus(landed.key)) deps.focusList();
    },
    after(key) {
      const where = page.whereOf(key);
      if (where !== null) addAt(where.at + 1);
    },
    append() {
      addAt(page.sheet()?.view.length ?? 0);
    },
    pick(key, language, id) {
      const row = page.row();
      const place = placeOf(key, language);
      if (row === undefined || place === null) return;
      const name = deps.files.pickName(place, id);
      stopPlaying(key, language, id);
      const picture = model.meta.assets.find((asset) => asset.id === id);
      const edit =
        language === null
          ? setBlockPicture(
              model,
              place,
              picture !== undefined && isPictureAsset(picture) ? picture : null,
              place.adds,
              name,
            )
          : setBlockVoice(model, place, language, id, place.adds, name);
      if (place.adds) {
        if (edit === null) return;
        deps.wait(null);
      }
      if (!commit(edit)) return;
      deps.files.dismiss(place);
      // A row left without its file went: the keyboard stays at its place.
      const landed = place.adds ? page.keyAt(place.at) : key;
      if (landed === null || !deps.sheet().focus(landed)) {
        if (!deps.land(place.at)) deps.land(place.at - 1);
      }
    },
    upload(key, language, file) {
      const place = placeOf(key, language);
      if (place === null) return;
      const waiting = deps.pending();
      if (place.adds && waiting !== null) deps.wait({ ...waiting, uploading: { language } });
      deps.files.upload(file, place);
    },
    dismiss(key, language) {
      const place = placeOf(key, language);
      if (place !== null) deps.files.dismiss(place);
      deps.sheet().focusSlot(key, language, 'near');
    },
  };
  return { events, writeText };
}
