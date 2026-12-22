import type { AssetId } from '@open-northland/data';
import { type AssetKind, assetKindOf, MAX_LABEL_CHARS } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { iconButton, REMOVING } from '../../../controls/icon-button.js';
import { showStored, takeBackOnEscape, writeStored } from '../../../controls/stored-text.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { cancelButton, type FilmRowEvents, progressLine, subtitlesRow } from './film-rows.js';
import { lengthText } from './film-words.js';
import { createRefusalNote } from './refusal-note.js';
import type { FileRow, FilesTabEvents } from './tab.js';
import { type FileWordsContext, fileSize, useText } from './words.js';

/** The glyph beside a file's name, by its kind. */
const KIND_GLYPH: Readonly<Record<AssetKind, string>> = {
  picture: SHELL_GLYPH.picture,
  recording: SHELL_GLYPH.sound,
  film: SHELL_GLYPH.film,
  subtitles: SHELL_GLYPH.alignLeft,
};

export interface FileRowDeps {
  readonly context: () => FileWordsContext;
  readonly events: Pick<
    FilesTabEvents,
    'rename' | 'open' | 'remove' | 'cancelFilm' | 'play' | 'stop' | 'watch' | 'preview' | 'dismiss'
  >;
  /** How many columns the table has, which a line under the row spans. */
  readonly columns: () => number;
  /** Ask for the file that takes the place of `row`'s. */
  readonly replace: (row: FileRow) => void;
  /** What the lines of `row`'s film ask of the tab. */
  readonly films: (row: FileRow) => FilmRowEvents;
  /** Set the thumbnail of `image` once it comes into view. */
  readonly thumbInView: (image: HTMLImageElement) => void;
}

/** The row of one listed file, kept while the file stays in the table, so typing in its name field
 *  survives redraws. */
export interface HeldFileRow {
  readonly element: HTMLTableRowElement;
  readonly nameInput: HTMLInputElement;
  /** Show `row` while file `playing` plays; its rows of the table: its own, then its film's subtitles and
   *  why a replacement was refused, where it has them. */
  show(row: FileRow, playing: AssetId | null): HTMLTableRowElement[];
}

/** An action of a file's row as an icon; `tip` says more than its name where the name is not enough. */
function rowIcon(
  glyph: string,
  label: string,
  run: () => void,
  kind?: typeof REMOVING,
  tip = label,
): HTMLButtonElement {
  const control = iconButton(glyph, label, kind);
  setTip(control, tip);
  control.addEventListener('click', () => {
    if (!isDisabled(control)) run();
  });
  return control;
}

export function createFileRow(first: FileRow, deps: FileRowDeps): HeldFileRow {
  const { context, events } = deps;
  const kind = assetKindOf(first.asset.type);
  let shown = first;
  /** A film's line of subtitles, kept while its lines stay the same so the keyboard stays in it. */
  let subtitles: { readonly key: string; readonly tr: HTMLTableRowElement } | null = null;

  const tr = element('tr', 'editor-files__row');
  tr.tabIndex = -1;
  tr.dataset.asset = first.asset.id;
  const nameCell = element('td', '');
  const labelWrap = element('span', 'editor-files__name', KIND_GLYPH[kind]);
  const thumb = kind === 'picture' || kind === 'film' ? element('img', 'editor-files__rowthumb') : null;
  if (thumb !== null) {
    thumb.alt = '';
    // A film shows its poster.
    thumb.dataset.thumb = first.film?.poster ?? first.asset.id;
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
  nameCell.append(labelWrap, missing);
  const kindCell = element('td', '');
  const sizeCell = element('td', 'editor-files__size');
  const usesCell = element('td', 'editor-files__uses');
  const actionsCell = element('td', 'editor-files__actions');
  tr.append(nameCell, kindCell, sizeCell, usesCell, actionsCell);

  const commitName = (): void => {
    events.rename(shown, nameInput.value);
    writeStored(nameInput, shown.label);
  };
  nameInput.addEventListener('change', commitName);
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) commitName();
  });
  takeBackOnEscape(nameInput, () => shown.label);

  function showName(row: FileRow): void {
    const { words } = context();
    nameInput.placeholder = row.fallback;
    nameInput.setAttribute('aria-label', words.nameField);
    setTip(nameInput, words.nameField);
    showStored(nameInput, row.label);
    setHidden(uploaded, row.uploaded === null);
    write(uploaded, row.uploaded ?? '');
    setHidden(missing, row.held);
    write(missing, words.missing);
    if (thumb === null) return;
    setHidden(thumb, !row.held);
    if (row.held && !thumb.hasAttribute('src')) deps.thumbInView(thumb);
  }

  /** The size of the file, or how far a film that takes its place is, over its length and what it was
   *  before it entered the map. */
  function showSize(row: FileRow): void {
    if (row.progress !== null) {
      sizeCell.replaceChildren(progressLine(row.progress.text, row.progress.share));
      return;
    }
    write(sizeCell, row.replacing ? context().words.converting : fileSize(row.asset.bytes, context()));
    const under = (text: string): void => {
      const line = element('small', '');
      write(line, text);
      sizeCell.append(line);
    };
    const seconds = row.film?.seconds ?? null;
    if (seconds !== null) under(lengthText(seconds, context()));
    if (row.source !== null && !row.replacing) under(row.source);
  }

  /** Where the map uses the file, each a link that opens it, or that nothing does. */
  function showUses(row: FileRow): void {
    const { words, listJoiner } = context();
    if (row.uses.length === 0) {
      const tag = element('span', 'editor-files__tag');
      write(tag, words.unused);
      const note = element('small', '');
      write(note, words.unusedNote);
      usesCell.replaceChildren(tag, note);
      return;
    }
    const links = row.uses.map((use) => {
      const link = button('editor-texts__link');
      write(link, useText(use, context()));
      link.addEventListener('click', () => events.open(shown, use));
      return link;
    });
    usesCell.replaceChildren(...links.flatMap((link, at) => (at === 0 ? [link] : [listJoiner, link])));
  }

  function actionsOf(row: FileRow, playing: AssetId | null): HTMLElement[] {
    const { words } = context();
    const { progress } = row;
    if (progress !== null) return [cancelButton(context(), () => events.cancelFilm(progress.key))];
    if (row.replacing) return [];
    const remove = rowIcon(GLYPH.bin, words.remove, () => events.remove(shown), REMOVING);
    // Subtitles stand on their film's row; a file of them no film names only leaves.
    if (kind === 'subtitles') return [remove];
    const plays = playing === row.asset.id;
    const look =
      kind === 'recording'
        ? rowIcon(plays ? GLYPH.stop : SHELL_GLYPH.play, plays ? words.stop : words.play, () =>
            plays ? events.stop() : events.play(row.asset.id),
          )
        : kind === 'film'
          ? rowIcon(SHELL_GLYPH.play, words.films.watch, () => events.watch(shown))
          : rowIcon(GLYPH.eye, words.preview, () => events.preview(shown));
    setDisabled(look, !row.held);
    if (!row.held) setTip(look, words.noBytes);
    const replace = rowIcon(
      GLYPH.swap,
      words.replace,
      () => deps.replace(shown),
      undefined,
      words.replaceTip,
    );
    replace.dataset.action = 'replace';
    return [look, replace, remove];
  }

  /** The line of a film's subtitles under its row, made again only when its lines change. */
  function filmLines(row: FileRow): HTMLTableRowElement[] {
    if (row.film === null) return [];
    const key = JSON.stringify(row.film.subtitles);
    if (subtitles?.key !== key)
      subtitles = {
        key,
        tr: subtitlesRow(row.asset.id, row.film.subtitles, deps.columns(), context(), deps.films(row)),
      };
    return [subtitles.tr];
  }

  function refusalLine(row: FileRow, refusal: string): HTMLTableRowElement {
    const line = element('tr', 'editor-files__rowrefusal');
    line.dataset.refused = row.asset.id;
    const cell = element('td', '');
    cell.colSpan = deps.columns();
    const note = createRefusalNote('editor-files__error--row', () => events.dismiss());
    note.say([refusal], context().words.dismiss);
    cell.append(note.element);
    line.append(cell);
    return line;
  }

  return {
    element: tr,
    nameInput,
    show(row, playing) {
      shown = row;
      if (row.uses.length === 0) tr.dataset.unused = 'true';
      else delete tr.dataset.unused;
      showName(row);
      write(kindCell, context().words.kinds[kind]);
      showSize(row);
      showUses(row);
      actionsCell.replaceChildren(...actionsOf(row, playing));
      return [tr, ...filmLines(row), ...(row.refusal === null ? [] : [refusalLine(row, row.refusal)])];
    },
  };
}
