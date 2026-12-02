import type { AssetId } from '@open-northland/data';
import type { AssetUse } from '@open-northland/editor/assets';
import type { EditorDocument } from '@open-northland/editor/model';
import type { Asset } from '@open-northland/map-format';
import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { formatMessage, pluralForm } from '../../../../i18n/index.js';
import { createFlash } from '../../../shell/flash.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { noteLine } from '../../../shell/note.js';
import type { RoomSizeState } from './room-size.js';
import type { PendingUpload } from './session.js';
import { budgetSize, type FileWordsContext, fileSize, mib, recordingMinutes, useText } from './words.js';
import './files.css';

/** From this share of the cap the budget bar warns, an editor design value. */
const BUDGET_WARN_SHARE = 0.85;
const PERCENT = 100;

/** What a picker offers for each kind of upload; the content decides
 *  what a file is, never this list. */
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/webp'];
const RECORDING_TYPES = ['audio/*', '.wav', '.mp3', '.m4a', '.flac', '.ogg', '.opus', '.webm'];
export const UPLOAD_ACCEPT = {
  picture: PICTURE_TYPES.join(','),
  recording: RECORDING_TYPES.join(','),
  any: [...PICTURE_TYPES, ...RECORDING_TYPES].join(','),
} as const;

/** One file of the map as the table lists it. */
export interface FileRow {
  readonly asset: Asset;
  readonly name: string;
  /** The name it was uploaded under this session, where the row is named otherwise. */
  readonly uploaded: string | null;
  /** What it was before it entered the map, for a file uploaded this session. */
  readonly source: string | null;
  readonly uses: readonly AssetUse[];
  /** Whether the session holds its bytes, which a preview and playing need. */
  readonly held: boolean;
  /** A replacement for it still converts. */
  readonly replacing: boolean;
  /** Why a replacement for it was refused. */
  readonly refusal: string | null;
}

export interface FilesTabView {
  readonly kind: EditorDocument['kind'];
  readonly budget: {
    readonly bytes: number;
    readonly maxBytes: number;
    readonly count: number;
    readonly maxCount: number;
  };
  /** What a room sends a joining player, against the relay's limit, and the name of a listed file
   *  the editor lacks, for which the room sends the documents alone. */
  readonly room: { readonly size: RoomSizeState; readonly maxBytes: number; readonly missing: string | null };
  readonly rows: readonly FileRow[];
  readonly pending: readonly PendingUpload[];
  /** The refusals of the last batch shown under the drop area. */
  readonly refusals: readonly string[];
  readonly playing: AssetId | null;
  /** The caps a picture and a recording keep, for the drop area's lines. */
  readonly caps: { readonly picture: number; readonly side: number; readonly recording: number };
}

export interface FilesTabEvents {
  add(files: readonly File[]): void;
  dismiss(): void;
  preview(row: FileRow): void;
  play(id: AssetId): void;
  stop(): void;
  replace(row: FileRow, file: File): void;
  remove(row: FileRow): void;
  removeUnused(): void;
  /** Opens where `row`'s file is used at `use`. */
  open(row: FileRow, use: AssetUse): void;
  /** The URL of picture `id` for its row's thumbnail, asked once the row is in view; null without
   *  its bytes. */
  thumb(id: AssetId): string | null;
}

export interface FilesTab {
  readonly element: HTMLElement;
  show(view: FilesTabView): void;
  /** Draws the bar „Pokój” alone and leaves the rows, and the control a dialog gives the keyboard
   *  back to on its close, in place. */
  showRoom(room: FilesTabView['room']): void;
  /** Puts the keyboard on „Zastąp” of the row of file `id`. */
  focusReplace(id: AssetId): void;
  /** Brings the row of file `id` into view and puts the keyboard on it. */
  focusRow(id: AssetId): void;
  /** Puts the keyboard on the row now at `index`, the last row past the end, or on „Dodaj plik” when
   *  no row is left: on the row and on none of its buttons, so a key held down acts on no other file. */
  focusRowAt(index: number): void;
  focusAdd(): void;
  /** Brings into view the refusals under the drop area, or under the row of file `row`, and puts the
   *  keyboard on their „Rozumiem”. */
  focusRefusal(row: AssetId | null): void;
}

/** One bar of „Pliki” with its line above and its note below. */
interface MeterView {
  /** How full the bar is, 1 at its limit. */
  readonly share: number;
  readonly line: string;
  readonly tip: string | null;
  readonly label: string;
  readonly note: string;
}

/** A bar that fills plain, striped gold from `BUDGET_WARN_SHARE` and striped red at its limit. */
function createMeter(): { readonly root: HTMLElement; show(view: MeterView): void } {
  const root = element('div', 'editor-files__budget');
  const line = element('p', 'editor-files__budgetline');
  const bar = element('div', 'editor-files__bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(PERCENT));
  const fill = element('i', '');
  bar.append(fill);
  const note = element('p', 'editor-note');
  root.append(line, bar, note);
  return {
    root,
    show(view) {
      write(line, view.line);
      if (view.tip !== null) setTip(line, view.tip);
      root.dataset.state = view.share >= 1 ? 'full' : view.share >= BUDGET_WARN_SHARE ? 'near' : 'ok';
      const shown = Math.min(1, view.share);
      fill.style.width = `${shown * PERCENT}%`;
      setAttribute(bar, 'aria-valuenow', String(Math.round(shown * PERCENT)));
      setAttribute(bar, 'aria-label', view.label);
      write(note, view.note);
    },
  };
}

/**
 * The tab „Pliki”: the budget of the map's files and their count against the
 * format's caps, what a room sends a joining player against the relay's limit, the drop area with
 * „Dodaj plik”, what it takes and how many files convert, the last batch's refusals, and the table
 * of the map's files with where each is used and what can be done with it. A recording that converts
 * is a row without actions, and so is a file a replacement for converts; a file nothing uses carries
 * the tag „nieużywany”. A picture's row shows it small once the row comes into view. A row takes the
 * keyboard itself after the file before it went.
 */
export function createFilesTab(context: () => FileWordsContext, events: FilesTabEvents): FilesTab {
  const root = element('div', 'editor-texts__scrollbox editor-files');
  const box = element('div', 'editor-files__box');
  root.append(box);

  const budget = createMeter();
  const room = createMeter();

  const filePicker = (multiple: boolean, picked: (files: readonly File[]) => void): HTMLInputElement => {
    const input = element('input', '');
    input.type = 'file';
    input.multiple = multiple;
    input.hidden = true;
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      if (files.length > 0) picked(files);
    });
    return input;
  };
  const picker = filePicker(true, (files) => events.add(files));
  picker.accept = UPLOAD_ACCEPT.any;
  let replacing: FileRow | null = null;
  const replacer = filePicker(false, ([file]) => {
    if (file !== undefined && replacing !== null) events.replace(replacing, file);
    replacing = null;
  });

  const drop = element('div', 'editor-files__drop');
  const dropLead = element('div', 'editor-files__droplead');
  const dropText = element('b', '');
  const add = button('on-button on-button--primary', GLYPH.plus);
  const addLabel = element('span', '');
  add.append(addLabel);
  add.addEventListener('click', () => picker.click());
  const converting = element('span', 'editor-files__converting');
  converting.setAttribute('aria-live', 'polite');
  const convertingText = element('span', '');
  converting.append(element('i', 'editor-files__spinner'), convertingText);
  dropLead.append(dropText, add, converting);
  const caps = element('ul', 'editor-files__caps');
  const supported = element('p', 'editor-note editor-files__supported');
  drop.append(dropLead, caps, supported, picker, replacer);
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.dataset.over = 'true';
  });
  drop.addEventListener('dragleave', () => delete drop.dataset.over);
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    delete drop.dataset.over;
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) events.add(files);
  });

  const alert = (className: string): { node: HTMLElement; list: HTMLElement; dismiss: HTMLButtonElement } => {
    const node = element('div', `editor-files__error ${className}`);
    node.setAttribute('role', 'alert');
    const list = element('ul', 'editor-files__errorlist');
    const dismiss = button('on-button');
    dismiss.addEventListener('click', () => events.dismiss());
    node.append(element('span', 'editor-files__errorglyph', GLYPH.warning), list, dismiss);
    return { node, list, dismiss };
  };
  const error = alert('');

  const empty = element('div', 'editor-files__empty');
  const table = element('table', 'editor-files__table');
  const head = element('thead', '');
  const body = element('tbody', '');
  table.append(head, body);
  const unusedLine = element('p', 'editor-note editor-files__unusedline');
  const unusedText = element('span', '');
  const removeUnused = button('editor-texts__link');
  removeUnused.addEventListener('click', () => events.removeUnused());
  unusedLine.append(unusedText, removeUnused);
  box.append(budget.root, room.root, drop, error.node, empty, table, unusedLine);

  const cell = (text: string, className = ''): HTMLTableCellElement => {
    const node = element('td', className);
    write(node, text);
    return node;
  };
  const action = (label: string, run: () => void, className = 'on-button'): HTMLButtonElement => {
    const control = button(className);
    write(control, label);
    control.addEventListener('click', () => {
      if (!isDisabled(control)) run();
    });
    return control;
  };
  const lines = (list: HTMLElement, texts: readonly string[]): void => {
    list.replaceChildren(
      ...texts.map((text) => {
        const item = element('li', '');
        write(item, text);
        return item;
      }),
    );
  };

  /** Sets a picture's thumbnail once its row comes into view, so a long list asks for no file it
   *  does not show. */
  const inView =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(
          (entries) => {
            for (const { isIntersecting, target } of entries) {
              if (!isIntersecting || !(target instanceof HTMLImageElement)) continue;
              inView?.unobserve(target);
              const url = events.thumb(target.dataset.thumb ?? '');
              if (url !== null) target.src = url;
            }
          },
          { root },
        );

  function nameCell(glyph: string, name: string, second: string | null = null): HTMLTableCellElement {
    const node = element('td', '');
    const label = element('span', 'editor-files__name', glyph);
    // The name and, under it, the name the file came under: beside the glyph and the thumbnail.
    const names = element('span', 'editor-files__names');
    const bold = element('b', 'editor-maptext');
    write(bold, name);
    names.append(bold);
    if (second !== null) {
      const line = element('small', 'editor-files__uploaded');
      write(line, second);
      names.append(line);
    }
    label.append(names);
    node.append(label);
    return node;
  }

  function fileRow(row: FileRow, view: FilesTabView): HTMLTableRowElement[] {
    const { words } = context();
    const recording = row.asset.type === 'audio/ogg';
    const tr = element('tr', 'editor-files__row');
    tr.tabIndex = -1;
    tr.dataset.asset = row.asset.id;
    if (row.uses.length === 0) tr.dataset.unused = 'true';
    const size = cell(
      row.replacing ? words.converting : fileSize(row.asset.bytes, context()),
      'editor-files__size',
    );
    if (row.source !== null && !row.replacing) {
      const before = element('small', '');
      write(before, row.source);
      size.append(before);
    }
    const uses = element('td', 'editor-files__uses');
    if (row.uses.length === 0) {
      const tag = element('span', 'editor-files__tag');
      write(tag, words.unused);
      const note = element('small', '');
      write(note, words.unusedNote);
      uses.append(tag, note);
    } else {
      for (const [at, use] of row.uses.entries()) {
        if (at > 0) uses.append(words.usesJoiner);
        uses.append(action(useText(use, context()), () => events.open(row, use), 'editor-texts__link'));
      }
    }
    const actions = element('td', 'editor-files__actions');
    if (!row.replacing) {
      const playing = view.playing === row.asset.id;
      const look = recording
        ? action(playing ? words.stop : words.play, () =>
            playing ? events.stop() : events.play(row.asset.id),
          )
        : action(words.preview, () => events.preview(row));
      setDisabled(look, !row.held);
      if (!row.held) setTip(look, words.noBytes);
      const replace = action(words.replace, () => {
        replacing = row;
        replacer.accept = recording ? UPLOAD_ACCEPT.recording : UPLOAD_ACCEPT.picture;
        replacer.click();
      });
      replace.dataset.action = 'replace';
      setTip(replace, words.replaceTip);
      const remove = action(words.remove, () => events.remove(row), 'on-button editor-files__remove');
      actions.append(look, replace, remove);
    }
    const name = nameCell(recording ? SHELL_GLYPH.sound : SHELL_GLYPH.picture, row.name, row.uploaded);
    if (!recording && row.held) {
      const thumb = element('img', 'editor-files__rowthumb');
      thumb.alt = '';
      thumb.dataset.thumb = row.asset.id;
      name.querySelector('.editor-files__name')?.prepend(thumb);
      inView?.observe(thumb);
    }
    if (!row.held) {
      const missing = element('small', 'editor-files__missing');
      write(missing, words.missing);
      name.append(missing);
    }
    tr.append(name, cell(recording ? words.kinds.recording : words.kinds.picture), size, uses, actions);
    if (row.refusal === null) return [tr];
    const note = element('tr', 'editor-files__rowrefusal');
    note.dataset.refused = row.asset.id;
    const td = element('td', '');
    td.colSpan = heads().length;
    const refused = alert('editor-files__error--row');
    lines(refused.list, [row.refusal]);
    write(refused.dismiss, words.dismiss);
    td.append(refused.node);
    note.append(td);
    return [tr, note];
  }

  function pendingRow(upload: PendingUpload): HTMLTableRowElement {
    const { words } = context();
    const tr = element('tr', 'editor-files__row editor-files__row--pending');
    tr.dataset.pending = String(upload.key);
    tr.append(
      nameCell(SHELL_GLYPH.sound, upload.name),
      cell(words.kinds.recording),
      cell(words.converting, 'editor-files__size'),
      element('td', ''),
      element('td', ''),
    );
    return tr;
  }

  function heads(): string[] {
    const { words } = context();
    return [words.columns.name, words.columns.kind, words.columns.size, words.columns.uses, ''];
  }

  const fileRows = () => [...body.querySelectorAll<HTMLTableRowElement>('tr[data-asset]')];
  const flash = createFlash();
  /** The pending rows already shown, so a new one is scrolled into view once. */
  const shownPending = new Set<number>();

  function showRoom(view: FilesTabView['room']): void {
    const { words } = context();
    const size = (bytes: number) => budgetSize(bytes, context());
    const sent = view.size;
    room.show({
      share: sent.kind === 'measured' ? sent.bytes / view.maxBytes : 0,
      line:
        sent.kind === 'measured'
          ? formatMessage(words.room, { used: size(sent.bytes), max: size(view.maxBytes) })
          : sent.kind === 'failed'
            ? words.roomFailed
            : words.roomMeasuring,
      tip: null,
      label: words.roomLabel,
      note: view.missing === null ? words.roomNote : formatMessage(words.roomMissing, { name: view.missing }),
    });
  }

  return {
    element: root,
    showRoom,
    show(view) {
      const { words, localeTag } = context();
      const size = (bytes: number) => budgetSize(bytes, context());
      budget.show({
        share: view.budget.bytes / view.budget.maxBytes,
        line: formatMessage(words.budget, { used: size(view.budget.bytes), max: size(view.budget.maxBytes) }),
        tip: words.budgetTip,
        label: words.budgetLabel,
        note: formatMessage(words.count, { count: view.budget.count, max: view.budget.maxCount }),
      });
      showRoom(view.room);

      write(dropText, words.drop);
      write(addLabel, words.add);
      const count = view.pending.length;
      setHidden(converting, count === 0);
      write(convertingText, formatMessage(pluralForm(count, words.convertingCount, localeTag), { count }));
      const line = (text: string): HTMLLIElement => {
        const item = element('li', '');
        write(item, text);
        return item;
      };
      caps.replaceChildren(
        line(
          formatMessage(words.caps.picture, {
            size: mib(view.caps.picture),
            side: view.caps.side,
          }),
        ),
        line(
          formatMessage(words.caps.recording, {
            size: mib(view.caps.recording),
            minutes: recordingMinutes(),
          }),
        ),
        line(words.caps.minimap),
      );
      write(supported, words.supported);

      setHidden(error.node, view.refusals.length === 0);
      lines(error.list, view.refusals);
      write(error.dismiss, words.dismiss);

      const ownRows = view.pending.filter((upload) => upload.row);
      const nothing = view.rows.length === 0 && ownRows.length === 0;
      setHidden(empty, !nothing);
      setHidden(table, nothing);
      if (nothing) {
        const title = element('h3', 'on-section');
        write(title, words.empty.title);
        const note = noteLine(view.kind === 'skirmish' ? words.empty.skirmish : words.empty.scenario);
        empty.replaceChildren(title, note);
      }
      const headRow = element('tr', '');
      for (const text of heads()) {
        const th = element('th', '');
        write(th, text);
        headRow.append(th);
      }
      head.replaceChildren(headRow);
      // A redraw keeps the keyboard on the row or on the button it was on.
      const focused = document.activeElement;
      const inRow = focused instanceof HTMLElement && body.contains(focused);
      const at = !inRow
        ? null
        : {
            asset: focused.closest<HTMLElement>('tr')?.dataset.asset,
            refused: focused.closest<HTMLElement>('tr')?.dataset.refused,
            button:
              focused instanceof HTMLButtonElement
                ? {
                    index: [...(focused.parentElement?.children ?? [])].indexOf(focused),
                    cell: focused.closest('td')?.cellIndex ?? -1,
                  }
                : null,
          };
      body.replaceChildren(...view.rows.flatMap((row) => fileRow(row, view)), ...ownRows.map(pendingRow));
      inView?.takeRecords();
      if (at?.refused !== undefined) {
        body.querySelector<HTMLButtonElement>(`tr[data-refused="${at.refused}"] button`)?.focus();
      }
      if (at !== null && at.asset !== undefined) {
        const row = body.querySelector<HTMLTableRowElement>(`tr[data-asset="${at.asset}"]`);
        if (at.button === null) row?.focus();
        else row?.cells[at.button.cell]?.querySelectorAll('button')[at.button.index]?.focus();
      }
      for (const upload of ownRows) {
        if (shownPending.has(upload.key)) continue;
        shownPending.add(upload.key);
        body.querySelector(`tr[data-pending="${upload.key}"]`)?.scrollIntoView({ block: 'nearest' });
      }

      const unused = view.rows.filter((row) => row.uses.length === 0).length;
      setHidden(unusedLine, unused === 0);
      write(
        unusedText,
        `${formatMessage(pluralForm(unused, words.unusedLine, localeTag), { count: unused })} `,
      );
      write(removeUnused, words.removeUnused);
    },
    focusReplace(id) {
      const button = body.querySelector<HTMLButtonElement>(
        `tr[data-asset="${id}"] button[data-action="replace"]`,
      );
      button?.scrollIntoView({ block: 'nearest' });
      button?.focus();
    },
    focusRow(id) {
      const row = body.querySelector<HTMLTableRowElement>(`tr[data-asset="${id}"]`);
      // Whole in view, clear of the list's edges, and outlined for a moment.
      row?.scrollIntoView({ block: 'center' });
      row?.focus();
      flash.show(row);
    },
    focusRowAt(index) {
      const rows = fileRows();
      (rows[Math.min(index, rows.length - 1)] ?? add).focus();
    },
    focusAdd: () => add.focus(),
    focusRefusal(row) {
      const note = row === null ? error.node : body.querySelector(`tr[data-refused="${row}"]`);
      // In the middle of the list, clear of the toast at the window's foot.
      note?.scrollIntoView({ block: 'center' });
      note?.querySelector('button')?.focus();
    },
  };
}
