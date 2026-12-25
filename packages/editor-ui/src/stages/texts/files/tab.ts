import type { AssetId, Language } from '@open-northland/data';
import type { AssetUse } from '@open-northland/editor/assets';
import type { EditorDocument } from '@open-northland/editor/model';
import { countText, formatMessage } from '@open-northland/i18n';
import { type Asset, type AssetKind, assetKindOf, MAX_LABEL_CHARS } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { createExplanation } from '../../../controls/explanation.js';
import { createFlash } from '../../../controls/flash.js';
import { iconButton, REMOVING } from '../../../controls/icon-button.js';
import { noteLine } from '../../../controls/note.js';
import { showStored, writeStored } from '../../../controls/stored-text.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import type { PosterWait } from '../../../uploads/film/jobs.js';
import {
  cancelButton,
  createFilmJobRow,
  FILM_ACCEPT,
  type FilmJobView,
  type FilmRowEvents,
  posterWaitRow,
  progressLine,
  SUBTITLES_ACCEPT,
  type SubtitlesLine,
  subtitlesRow,
} from './film-rows.js';
import { lengthText } from './film-words.js';
import type { RoomSizeState } from './room-size.js';
import type { PendingUpload } from './session.js';
import { budgetSize, type FileWordsContext, fileSize, mib, recordingMinutes, useText } from './words.js';
import './files.css';

/** The glyph beside a file's name, by its kind. */
const KIND_GLYPH: Readonly<Record<AssetKind, string>> = {
  picture: SHELL_GLYPH.picture,
  recording: SHELL_GLYPH.sound,
  film: SHELL_GLYPH.film,
  subtitles: SHELL_GLYPH.alignLeft,
  graphics: SHELL_GLYPH.picture,
};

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
  film: FILM_ACCEPT,
  subtitles: SUBTITLES_ACCEPT,
  any: [...PICTURE_TYPES, ...RECORDING_TYPES, FILM_ACCEPT].join(','),
} as const;

/** One file of the map as the table lists it. */
export interface FileRow {
  readonly asset: Asset;
  /** The name shown across the editor: the authored label, else `fallback`. */
  readonly name: string;
  /** The automatic name shown as placeholder when the file has no authored label. */
  readonly fallback: string;
  /** The authored label stored on the asset, or empty when unlabelled. */
  readonly label: string;
  /** The name it was uploaded under this session, where the row is named otherwise. */
  readonly uploaded: string | null;
  /** What it was before it entered the map, for a file uploaded this session. */
  readonly source: string | null;
  readonly uses: readonly AssetUse[];
  /** Whether the session holds its bytes, which a preview and playing need. */
  readonly held: boolean;
  /** A replacement for it still converts. */
  readonly replacing: boolean;
  /** A film that converts to take its place: the job and its step in words. */
  readonly progress: { readonly key: number; readonly text: string; readonly share: number } | null;
  /** A film's poster, its length in seconds where its bytes tell it, and its subtitles. */
  readonly film: {
    readonly poster: AssetId;
    readonly seconds: number | null;
    readonly subtitles: readonly SubtitlesLine[];
  } | null;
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
  /** The bytes the films hold against their own cap; null while the map has none and none converts. */
  readonly films: { readonly bytes: number; readonly maxBytes: number } | null;
  /** What a room sends a joining player, films that travel included, against the relay's limit; the
   *  name of a listed file the editor lacks, for which the room sends the documents alone; and the
   *  films that stay behind. */
  readonly room: {
    readonly size: RoomSizeState;
    readonly maxBytes: number;
    readonly missing: string | null;
    readonly behind: readonly string[];
  };
  readonly rows: readonly FileRow[];
  readonly pending: readonly PendingUpload[];
  /** How many files convert, for the list, a slot or another file's place. */
  readonly converting: number;
  /** The films that convert for the list. */
  readonly filmJobs: readonly FilmJobView[];
  /** The films that wait for a picture to show before they play. */
  readonly posterWaits: readonly PosterWait[];
  /** The refusals of the last batch shown under „Dodaj plik”. */
  readonly refusals: readonly string[];
  readonly playing: AssetId | null;
  /** The caps a picture and a film keep, for the help's lines. */
  readonly caps: {
    readonly picture: number;
    readonly side: number;
    readonly film: number;
    readonly filmSides: { readonly width: number; readonly height: number };
  };
}

export interface FilesTabEvents {
  add(files: readonly File[]): void;
  dismiss(): void;
  preview(row: FileRow): void;
  /** Plays a film in a window. */
  watch(row: FileRow): void;
  /** Stops the film that converts under `key`. */
  cancelFilm(key: number): void;
  /** Takes `file` as the poster of the film that waits under `key`. */
  poster(key: number, file: File): void;
  dropPoster(key: number): void;
  /** Gives `row`'s film the subtitles of `file` in `language`, or takes them off for null. */
  subtitles(row: FileRow, language: Language, file: File | null): void;
  play(id: AssetId): void;
  stop(): void;
  rename(row: FileRow, label: string): void;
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
  /** Brings the row of file `id` into view and puts the keyboard in its name field. */
  focusName(id: AssetId): void;
  /** Puts the keyboard on the row now at `index`, the last row past the end, or on „Dodaj plik” when
   *  no row is left: on the row and on none of its buttons, so a key held down acts on no other file. */
  focusRowAt(index: number): void;
  focusAdd(): void;
  /** Brings into view the refusals under „Dodaj plik”, or under the row of file `row`, and puts the
   *  keyboard on their „Rozumiem”. */
  focusRefusal(row: AssetId | null): void;
}

/** One bar of „Pliki” with its line above and, where it has one, its note below. */
interface MeterView {
  /** How full the bar is, 1 at its limit. */
  readonly share: number;
  readonly line: string;
  readonly tip: string;
  readonly label: string;
  readonly note: string | null;
}

/** A bar that fills plain, striped gold from `BUDGET_WARN_SHARE` and striped red at its limit. */
function createMeter(meter: 'files' | 'films' | 'room'): {
  readonly root: HTMLElement;
  show(view: MeterView): void;
} {
  const root = element('div', 'editor-files__budget');
  root.dataset.meter = meter;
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
      setTip(root, view.tip);
      root.dataset.state = view.share >= 1 ? 'full' : view.share >= BUDGET_WARN_SHARE ? 'near' : 'ok';
      const shown = Math.min(1, view.share);
      fill.style.width = `${shown * PERCENT}%`;
      setAttribute(bar, 'aria-valuenow', String(Math.round(shown * PERCENT)));
      setAttribute(bar, 'aria-label', view.label);
      setHidden(note, view.note === null);
      write(note, view.note ?? '');
    },
  };
}

/** The tab „Pliki”. A picture's row shows it small once the row comes into view; a row takes the
 *  keyboard itself after the file before it went. */
export function createFilesTab(context: () => FileWordsContext, events: FilesTabEvents): FilesTab {
  const root = element('div', 'editor-texts__scrollbox editor-files');
  const box = element('div', 'editor-files__box');
  root.append(box);

  const budget = createMeter('files');
  const filmBudget = createMeter('films');
  const room = createMeter('room');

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
  /** The film waiting for a poster, and the film and language subtitles are picked for. */
  let posterFor: number | null = null;
  const posterPicker = filePicker(false, ([file]) => {
    if (file !== undefined && posterFor !== null) events.poster(posterFor, file);
    posterFor = null;
  });
  posterPicker.accept = UPLOAD_ACCEPT.picture;
  posterPicker.dataset.pick = 'poster';
  let subtitlesFor: { readonly row: FileRow; readonly language: Language } | null = null;
  const subtitlesPicker = filePicker(false, ([file]) => {
    if (file !== undefined && subtitlesFor !== null)
      events.subtitles(subtitlesFor.row, subtitlesFor.language, file);
    subtitlesFor = null;
  });
  subtitlesPicker.accept = UPLOAD_ACCEPT.subtitles;
  subtitlesPicker.dataset.pick = 'subtitles';
  /** What a film's rows ask of the tab, for the film of `row` or none. */
  const filmEvents = (row: FileRow | null): FilmRowEvents => ({
    cancel: (key) => events.cancelFilm(key),
    pickPoster(key) {
      posterFor = key;
      posterPicker.click();
    },
    dropPoster: (key) => events.dropPoster(key),
    pickSubtitles(language) {
      if (row === null) return;
      subtitlesFor = { row, language };
      subtitlesPicker.click();
    },
    removeSubtitles(language) {
      if (row !== null) events.subtitles(row, language, null);
    },
  });

  const lead = element('div', 'editor-files__lead');
  const add = button('on-button on-button--primary', GLYPH.plus);
  const addLabel = element('span', '');
  add.append(addLabel);
  add.addEventListener('click', () => picker.click());
  const { button: helpName } = context().words.help;
  const help = createExplanation(helpName, helpName);
  const converting = element('span', 'editor-files__converting');
  converting.setAttribute('aria-live', 'polite');
  const convertingText = element('span', '');
  converting.append(element('i', 'editor-files__spinner'), convertingText);
  lead.append(add, help.button, converting, picker, replacer, posterPicker, subtitlesPicker);

  // The whole tab takes dropped files; text dragged into a name field stays the field's.
  const dragsFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true;
  root.addEventListener('dragover', (event) => {
    if (!dragsFiles(event)) return;
    event.preventDefault();
    root.dataset.over = 'true';
  });
  root.addEventListener('dragleave', (event) => {
    if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
    delete root.dataset.over;
  });
  root.addEventListener('drop', (event) => {
    delete root.dataset.over;
    if (!dragsFiles(event)) return;
    event.preventDefault();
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
  box.append(budget.root, filmBudget.root, room.root, lead, help.text, error.node, empty, table, unusedLine);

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
  /** An action of a file's row as an icon; `tip` says more than its name where the name is not enough. */
  const rowIcon = (
    glyph: string,
    label: string,
    run: () => void,
    kind?: typeof REMOVING,
    tip = label,
  ): HTMLButtonElement => {
    const control = iconButton(glyph, label, kind);
    setTip(control, tip);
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

  interface HeldRow {
    row: FileRow;
    readonly tr: HTMLTableRowElement;
    readonly nameInput: HTMLInputElement;
    readonly uploaded: HTMLElement;
    readonly missing: HTMLElement;
    readonly thumb: HTMLImageElement | null;
    readonly kindCell: HTMLTableCellElement;
    readonly sizeCell: HTMLTableCellElement;
    readonly usesCell: HTMLTableCellElement;
    readonly actionsCell: HTMLTableCellElement;
    /** A film's line of subtitles, kept while its lines stay the same so the keyboard stays in it. */
    subtitles: { readonly key: string; readonly tr: HTMLTableRowElement } | null;
  }
  /** Kept per listed asset while it stays in the table, so typing in its name field survives redraws. */
  const heldRows = new Map<AssetId, HeldRow>();

  function createHeldRow(row: FileRow): HeldRow {
    const kind = assetKindOf(row.asset.type);
    const tr = element('tr', 'editor-files__row');
    tr.tabIndex = -1;
    tr.dataset.asset = row.asset.id;
    const nameCellNode = element('td', '');
    const labelWrap = element('span', 'editor-files__name', KIND_GLYPH[kind]);
    let thumb: HTMLImageElement | null = null;
    if (kind === 'picture' || kind === 'film') {
      thumb = element('img', 'editor-files__rowthumb');
      thumb.alt = '';
      // A film shows its poster.
      thumb.dataset.thumb = row.film?.poster ?? row.asset.id;
      labelWrap.prepend(thumb);
    }
    const names = element('span', 'editor-files__names');
    const nameInput = quietTextField(
      element('input', 'editor-textfield editor-files__nameinput editor-maptext'),
    );
    nameInput.type = 'text';
    nameInput.maxLength = MAX_LABEL_CHARS;
    const uploaded = element('small', 'editor-files__uploaded');
    names.append(nameInput, uploaded);
    labelWrap.append(names);
    const missing = element('small', 'editor-files__missing');
    nameCellNode.append(labelWrap, missing);

    const kindCell = element('td', '');
    const sizeCell = element('td', 'editor-files__size');
    const usesCell = element('td', 'editor-files__uses');
    const actionsCell = element('td', 'editor-files__actions');
    tr.append(nameCellNode, kindCell, sizeCell, usesCell, actionsCell);

    const held: HeldRow = {
      row,
      tr,
      nameInput,
      uploaded,
      missing,
      thumb,
      kindCell,
      sizeCell,
      usesCell,
      actionsCell,
      subtitles: null,
    };
    const commitName = (): void => {
      events.rename(held.row, nameInput.value);
      writeStored(nameInput, held.row.label);
    };
    nameInput.addEventListener('change', commitName);
    nameInput.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter') commitName();
      if (event.key !== 'Escape' || nameInput.value === held.row.label) return;
      event.preventDefault();
      event.stopPropagation();
      writeStored(nameInput, held.row.label);
      nameInput.select();
    });
    return held;
  }

  function updateHeldRow(held: HeldRow, row: FileRow, view: FilesTabView): HTMLTableRowElement[] {
    held.row = row;
    const { words } = context();
    const kind = assetKindOf(row.asset.type);
    if (row.uses.length === 0) held.tr.dataset.unused = 'true';
    else delete held.tr.dataset.unused;

    held.nameInput.placeholder = row.fallback;
    held.nameInput.setAttribute('aria-label', words.nameField);
    setTip(held.nameInput, words.nameField);
    showStored(held.nameInput, row.label);
    setHidden(held.uploaded, row.uploaded === null);
    write(held.uploaded, row.uploaded ?? '');
    setHidden(held.missing, row.held);
    write(held.missing, words.missing);
    if (held.thumb !== null) {
      setHidden(held.thumb, !row.held);
      if (row.held && !held.thumb.hasAttribute('src')) inView?.observe(held.thumb);
    }

    write(held.kindCell, words.kinds[kind]);
    write(held.sizeCell, row.replacing ? words.converting : fileSize(row.asset.bytes, context()));
    const seconds = row.film?.seconds ?? null;
    if (row.progress !== null)
      held.sizeCell.replaceChildren(progressLine(row.progress.text, row.progress.share));
    else if (seconds !== null) {
      const length = element('small', '');
      write(length, lengthText(seconds, context()));
      held.sizeCell.append(length);
    }
    if (row.source !== null && !row.replacing && row.progress === null) {
      const before = element('small', '');
      write(before, row.source);
      held.sizeCell.append(before);
    }

    if (row.uses.length === 0) {
      const tag = element('span', 'editor-files__tag');
      write(tag, words.unused);
      const note = element('small', '');
      write(note, words.unusedNote);
      held.usesCell.replaceChildren(tag, note);
    } else {
      const nodes: (Node | string)[] = [];
      for (const [at, use] of row.uses.entries()) {
        if (at > 0) nodes.push(context().listJoiner);
        nodes.push(action(useText(use, context()), () => events.open(held.row, use), 'editor-texts__link'));
      }
      held.usesCell.replaceChildren(...nodes);
    }

    const remove = (): HTMLElement =>
      rowIcon(GLYPH.bin, words.remove, () => events.remove(held.row), REMOVING);
    const { progress } = row;
    if (progress !== null) {
      held.actionsCell.replaceChildren(cancelButton(context(), () => events.cancelFilm(progress.key)));
    } else if (row.replacing) {
      held.actionsCell.replaceChildren();
    } else if (kind === 'subtitles' || kind === 'graphics') {
      // Subtitles stand on their film's row; a file of them no film names only leaves. Imported
      // graphics are replaced through the peoples dialog, where their palettes are read too.
      held.actionsCell.replaceChildren(remove());
    } else {
      const playing = view.playing === row.asset.id;
      const look =
        kind === 'recording'
          ? rowIcon(playing ? GLYPH.stop : SHELL_GLYPH.play, playing ? words.stop : words.play, () =>
              playing ? events.stop() : events.play(row.asset.id),
            )
          : kind === 'film'
            ? rowIcon(SHELL_GLYPH.play, words.films.watch, () => events.watch(held.row))
            : rowIcon(GLYPH.eye, words.preview, () => events.preview(held.row));
      setDisabled(look, !row.held);
      if (!row.held) setTip(look, words.noBytes);
      const replace = rowIcon(
        GLYPH.swap,
        words.replace,
        () => {
          replacing = held.row;
          replacer.accept = UPLOAD_ACCEPT[kind];
          replacer.click();
        },
        undefined,
        words.replaceTip,
      );
      replace.dataset.action = 'replace';
      held.actionsCell.replaceChildren(look, replace, remove());
    }

    const trs = [held.tr, ...filmLines(held, row)];
    if (row.refusal === null) return trs;
    const note = element('tr', 'editor-files__rowrefusal');
    note.dataset.refused = row.asset.id;
    const td = element('td', '');
    td.colSpan = heads().length;
    const refused = alert('editor-files__error--row');
    lines(refused.list, [row.refusal]);
    write(refused.dismiss, words.dismiss);
    td.append(refused.node);
    note.append(td);
    return [...trs, note];
  }

  /** The line of a film's subtitles under its row, made again only when its lines change. */
  function filmLines(held: HeldRow, row: FileRow): HTMLTableRowElement[] {
    if (row.film === null) return [];
    const key = JSON.stringify(row.film.subtitles);
    if (held.subtitles?.key !== key)
      held.subtitles = {
        key,
        tr: subtitlesRow(row.asset.id, row.film.subtitles, heads().length, context(), filmEvents(row)),
      };
    return [held.subtitles.tr];
  }

  function nameCell(glyph: string, name: string): HTMLTableCellElement {
    const node = element('td', '');
    const label = element('span', 'editor-files__name', glyph);
    const names = element('span', 'editor-files__names');
    const bold = element('b', 'editor-maptext');
    write(bold, name);
    names.append(bold);
    label.append(names);
    node.append(label);
    return node;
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
  /** The rows of the films that convert for the list, by job. */
  const jobRows = new Map<number, ReturnType<typeof createFilmJobRow>>();
  /** The rows of the films that wait for a poster, by job, each made again as its picture converts. */
  const waitRows = new Map<number, { readonly converting: boolean; readonly tr: HTMLTableRowElement }>();
  /** The pending rows already shown, so a new one is scrolled into view once. */
  const shownPending = new Set<number>();

  function showRoom(view: FilesTabView['room']): void {
    const { words } = context();
    const size = (bytes: number) => budgetSize(bytes, context());
    const sent = view.size;
    const share = sent.kind === 'measured' ? sent.bytes / view.maxBytes : 0;
    const warnings = [
      ...(share > 1 ? [words.roomNote] : []),
      ...(view.missing === null ? [] : [formatMessage(words.roomMissing, { name: view.missing })]),
      ...(view.behind.length === 0
        ? []
        : [formatMessage(words.films.roomBehind, { names: view.behind.join(context().listJoiner) })]),
    ];
    room.show({
      share,
      line:
        sent.kind === 'measured'
          ? formatMessage(words.room, { used: size(sent.bytes), max: size(view.maxBytes) })
          : sent.kind === 'failed'
            ? words.roomFailed
            : words.roomMeasuring,
      tip: words.roomNote,
      label: words.roomLabel,
      note: warnings.length === 0 ? null : warnings.join(' '),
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
      const { films } = view;
      setHidden(filmBudget.root, films === null);
      if (films !== null)
        filmBudget.show({
          share: films.bytes / films.maxBytes,
          line: formatMessage(words.films.budget, { used: size(films.bytes), max: size(films.maxBytes) }),
          tip: words.films.budgetTip,
          label: words.films.budgetLabel,
          note: null,
        });
      showRoom(view.room);

      write(addLabel, words.add);
      setHidden(converting, view.converting === 0);
      write(convertingText, countText(words.convertingCount, view.converting, localeTag));
      const { picture, recording, film, subtitles, rights } = words.help;
      help.say([
        {
          name: picture.name,
          text: formatMessage(picture.text, { size: mib(view.caps.picture), side: view.caps.side }),
        },
        {
          name: recording.name,
          text: formatMessage(recording.text, {
            minutes: recordingMinutes('voice'),
            musicMinutes: recordingMinutes('music'),
          }),
        },
        {
          name: film.name,
          text: formatMessage(film.text, {
            size: mib(view.caps.film),
            width: view.caps.filmSides.width,
            height: view.caps.filmSides.height,
          }),
        },
        subtitles,
        rights,
        words.help.drop,
      ]);

      setHidden(error.node, view.refusals.length === 0);
      lines(error.list, view.refusals);
      write(error.dismiss, words.dismiss);

      const ownRows = view.pending.filter((upload) => upload.row);
      const jobKeys = new Set(view.filmJobs.map((job) => job.key));
      for (const key of [...jobRows.keys()]) if (!jobKeys.has(key)) jobRows.delete(key);
      const waitKeys = new Set(view.posterWaits.map((wait) => wait.key));
      for (const key of [...waitRows.keys()]) if (!waitKeys.has(key)) waitRows.delete(key);
      const startedJobs: HTMLTableRowElement[] = [];
      const filmRows = [
        ...view.filmJobs.map((job) => {
          const held = jobRows.get(job.key);
          const kept = held ?? createFilmJobRow(job, context(), filmEvents(null));
          if (held === undefined) startedJobs.push(kept.tr);
          jobRows.set(job.key, kept);
          kept.show(job);
          return kept.tr;
        }),
        ...view.posterWaits.map((wait) => {
          const held = waitRows.get(wait.key);
          if (held?.converting === wait.converting) return held.tr;
          const tr = posterWaitRow(wait, context(), filmEvents(null));
          waitRows.set(wait.key, { converting: wait.converting, tr });
          return tr;
        }),
      ];
      const nothing = view.rows.length === 0 && ownRows.length === 0 && filmRows.length === 0;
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
            subtitles: focused.closest<HTMLElement>('tr')?.dataset.subtitles,
            language: focused.dataset.language,
            action: focused.dataset.action,
            button:
              focused instanceof HTMLButtonElement
                ? {
                    index: [...(focused.parentElement?.children ?? [])].indexOf(focused),
                    cell: focused.closest('td')?.cellIndex ?? -1,
                  }
                : null,
          };
      const listedIds = new Set(view.rows.map((row) => row.asset.id));
      for (const id of [...heldRows.keys()]) if (!listedIds.has(id)) heldRows.delete(id);
      const nextRows = [
        ...view.rows.flatMap((row) => {
          const held = heldRows.get(row.asset.id) ?? createHeldRow(row);
          heldRows.set(row.asset.id, held);
          return updateHeldRow(held, row, view);
        }),
        ...ownRows.map(pendingRow),
        ...filmRows,
      ];
      const selection =
        inRow && focused instanceof HTMLInputElement
          ? { start: focused.selectionStart, end: focused.selectionEnd }
          : null;
      const sameRows =
        nextRows.length === body.children.length &&
        nextRows.every((tr, index) => body.children[index] === tr);
      if (!sameRows) body.replaceChildren(...nextRows);
      inView?.takeRecords();
      if (at?.refused !== undefined) {
        body.querySelector<HTMLButtonElement>(`tr[data-refused="${at.refused}"] button`)?.focus();
      }
      if (selection !== null && focused instanceof HTMLInputElement && body.contains(focused)) {
        if (document.activeElement !== focused) {
          focused.focus({ preventScroll: true });
          if (selection.start !== null && selection.end !== null) {
            focused.setSelectionRange(selection.start, selection.end);
          }
        }
      } else if (at !== null && at.asset !== undefined) {
        const row = body.querySelector<HTMLTableRowElement>(`tr[data-asset="${at.asset}"]`);
        if (at.button === null) row?.focus();
        else row?.cells[at.button.cell]?.querySelectorAll('button')[at.button.index]?.focus();
      } else if (at?.subtitles !== undefined) {
        const own = `tr[data-subtitles="${at.subtitles}"] button[data-language="${at.language}"]`;
        // Subtitles taken off take „Usuń” along, and „Dodaj napisy” stands in its language's place.
        const control =
          body.querySelector<HTMLButtonElement>(`${own}[data-action="${at.action}"]`) ??
          body.querySelector<HTMLButtonElement>(own);
        control?.focus({ preventScroll: true });
      } else if (inRow && body.contains(focused)) focused.focus({ preventScroll: true });
      // The row the keyboard was on went, as a cancelled film's does.
      if (inRow && !body.contains(document.activeElement)) add.focus({ preventScroll: true });
      for (const upload of ownRows) {
        if (shownPending.has(upload.key)) continue;
        shownPending.add(upload.key);
        body.querySelector(`tr[data-pending="${upload.key}"]`)?.scrollIntoView({ block: 'nearest' });
      }
      for (const row of startedJobs) row.scrollIntoView({ block: 'nearest' });

      const unused = view.rows.filter((row) => row.uses.length === 0).length;
      setHidden(unusedLine, unused === 0);
      write(unusedText, `${countText(words.unusedLine, unused, localeTag)} `);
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
    focusName(id) {
      const held = heldRows.get(id);
      held?.nameInput.scrollIntoView({ block: 'center' });
      held?.nameInput.focus();
      held?.nameInput.select();
      flash.show(held?.tr ?? null);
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
