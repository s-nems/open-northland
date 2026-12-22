import type { AssetId, Language } from '@open-northland/data';
import type { AssetUse } from '@open-northland/editor/assets';
import type { EditorDocument } from '@open-northland/editor/model';
import { countText, formatMessage } from '@open-northland/i18n';
import { type Asset, assetKindOf } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createExplanation } from '../../../controls/explanation.js';
import { createFlash } from '../../../controls/flash.js';
import { noteLine } from '../../../controls/note.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import type { PosterWait } from '../../../uploads/film/jobs.js';
import { createFileRow, type FileRowDeps, type HeldFileRow } from './file-row.js';
import {
  createFilmJobRow,
  FILM_ACCEPT,
  type FilmJobView,
  type FilmRowEvents,
  posterWaitRow,
  SUBTITLES_ACCEPT,
  type SubtitlesLine,
} from './film-rows.js';
import { createMeters } from './meters.js';
import { createRefusalNote } from './refusal-note.js';
import type { RoomSizeState } from './room-size.js';
import { keepingRowFocus } from './row-focus.js';
import type { PendingUpload } from './session.js';
import { type FileWordsContext, mib, recordingMinutes } from './words.js';
import './files.css';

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

/** The tab „Pliki”. A picture's row shows it small once the row comes into view; a row takes the
 *  keyboard itself after the file before it went. */
export function createFilesTab(context: () => FileWordsContext, events: FilesTabEvents): FilesTab {
  const root = element('div', 'editor-texts__scrollbox editor-files');
  const box = element('div', 'editor-files__box');
  root.append(box);

  const meters = createMeters(context);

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

  const error = createRefusalNote('', () => events.dismiss());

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
  box.append(...meters.elements, lead, help.text, error.element, empty, table, unusedLine);

  const cell = (text: string, className = ''): HTMLTableCellElement => {
    const node = element('td', className);
    write(node, text);
    return node;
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

  const rowDeps: FileRowDeps = {
    context,
    events,
    columns: () => heads().length,
    replace(row) {
      replacing = row;
      replacer.accept = UPLOAD_ACCEPT[assetKindOf(row.asset.type)];
      replacer.click();
    },
    films: filmEvents,
    thumbInView: (image) => inView?.observe(image),
  };
  /** Kept per listed asset while it stays in the table, so typing in its name field survives redraws. */
  const heldRows = new Map<AssetId, HeldFileRow>();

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

  return {
    element: root,
    showRoom: meters.showRoom,
    show(view) {
      const { words, localeTag } = context();
      meters.show(view);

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

      setHidden(error.element, view.refusals.length === 0);
      error.say(view.refusals, words.dismiss);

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
      keepingRowFocus(body, add, () => {
        const listedIds = new Set(view.rows.map((row) => row.asset.id));
        for (const id of [...heldRows.keys()]) if (!listedIds.has(id)) heldRows.delete(id);
        const nextRows = [
          ...view.rows.flatMap((row) => {
            const held = heldRows.get(row.asset.id) ?? createFileRow(row, rowDeps);
            heldRows.set(row.asset.id, held);
            return held.show(row, view.playing);
          }),
          ...ownRows.map(pendingRow),
          ...filmRows,
        ];
        const sameRows =
          nextRows.length === body.children.length &&
          nextRows.every((tr, index) => body.children[index] === tr);
        if (!sameRows) body.replaceChildren(...nextRows);
        inView?.takeRecords();
      });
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
      flash.show(held?.element ?? null);
    },
    focusRowAt(index) {
      const rows = fileRows();
      (rows[Math.min(index, rows.length - 1)] ?? add).focus();
    },
    focusAdd: () => add.focus(),
    focusRefusal(row) {
      const note = row === null ? error.element : body.querySelector(`tr[data-refused="${row}"]`);
      // In the middle of the list, clear of the toast at the window's foot.
      note?.scrollIntoView({ block: 'center' });
      note?.querySelector('button')?.focus();
    },
  };
}
