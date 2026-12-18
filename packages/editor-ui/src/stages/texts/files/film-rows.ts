import type { AssetId, Language } from '@open-northland/data';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setTip, write } from '@open-northland/ui/parts/dom';
import { iconButton, REMOVING } from '../../../controls/icon-button.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import type { PosterWait } from '../../../uploads/film/jobs.js';
import type { FileWordsContext } from './words.js';

const PERCENT = 100;

/** What „Pliki” takes for each kind of upload: a picker offers these, the content decides what a
 *  file is. */
export const FILM_ACCEPT = ['video/*', '.mp4', '.m4v', '.mov', '.mkv', '.webm'].join(',');
export const SUBTITLES_ACCEPT = ['.srt', '.vtt', 'text/vtt'].join(',');

/** A film that converts as a row of its own. */
export interface FilmJobView {
  readonly key: number;
  readonly name: string;
  /** Its step and how far, in words. */
  readonly text: string;
  /** How far, from 0 to 1. */
  readonly share: number;
}

/** A film's subtitles in one language as its row offers them: the file's name, null without one. */
export interface SubtitlesLine {
  readonly language: Language;
  readonly name: string;
  readonly file: string | null;
  /** The editor holds the subtitles' bytes. */
  readonly held: boolean;
}

export interface FilmRowEvents {
  cancel(key: number): void;
  /** Opens the picker of the picture a waiting film shows before it plays. */
  pickPoster(key: number): void;
  dropPoster(key: number): void;
  /** Opens the picker of the subtitles in `language`. */
  pickSubtitles(language: Language): void;
  removeSubtitles(language: Language): void;
}

function nameCell(name: string): HTMLTableCellElement {
  const node = element('td', '');
  const label = element('span', 'editor-files__name', SHELL_GLYPH.film);
  const names = element('span', 'editor-files__names');
  const bold = element('b', 'editor-maptext');
  write(bold, name);
  names.append(bold);
  label.append(names);
  node.append(label);
  return node;
}

/** A thin bar of how far a film converts, with its words. */
export function progressLine(text: string, share: number): HTMLElement {
  const line = element('span', 'editor-files__progress');
  const bar = element('span', 'editor-files__progressbar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(PERCENT));
  setAttribute(bar, 'aria-valuenow', String(Math.round(share * PERCENT)));
  setAttribute(bar, 'aria-label', text);
  const fill = element('i', 'editor-files__progressfill');
  fill.style.width = `${Math.min(1, share) * PERCENT}%`;
  bar.append(fill);
  const words = element('small', '');
  write(words, text);
  line.append(words, bar);
  return line;
}

export function cancelButton(context: FileWordsContext, run: () => void): HTMLButtonElement {
  const { films } = context.words;
  const control = button('on-button');
  write(control, films.cancel);
  setTip(control, films.cancelTip);
  control.addEventListener('click', run);
  return control;
}

/** The row of a film that converts for the list: its name, its step with a bar, and „Anuluj”. It is
 *  kept while the film converts, so the keyboard stays on „Anuluj” as the bar moves. */
export function createFilmJobRow(
  job: FilmJobView,
  context: FileWordsContext,
  events: FilmRowEvents,
): { readonly tr: HTMLTableRowElement; show(job: FilmJobView): void } {
  const tr = element('tr', 'editor-files__row editor-files__row--pending');
  tr.dataset.film = String(job.key);
  const size = element('td', 'editor-files__size');
  const actions = element('td', 'editor-files__actions');
  actions.append(cancelButton(context, () => events.cancel(job.key)));
  const kind = element('td', '');
  write(kind, context.words.kinds.film);
  tr.append(nameCell(job.name), kind, size, element('td', ''), actions);
  const show = (next: FilmJobView): void => {
    size.replaceChildren(progressLine(next.text, next.share));
  };
  show(job);
  return { tr, show };
}

/** The row of a converted film that waits for a picture to show before it plays. */
export function posterWaitRow(
  wait: PosterWait,
  context: FileWordsContext,
  events: FilmRowEvents,
): HTMLTableRowElement {
  const { films } = context.words;
  const tr = element('tr', 'editor-files__row editor-files__row--pending');
  tr.dataset.poster = String(wait.key);
  const note = element('td', 'editor-files__uses');
  write(note, wait.converting ? context.words.slot.converting : films.posterNeeded);
  const actions = element('td', 'editor-files__actions');
  if (!wait.converting) {
    const pick = button('on-button on-button--primary');
    write(pick, films.posterChoose);
    pick.addEventListener('click', () => events.pickPoster(wait.key));
    const drop = button('on-button');
    write(drop, films.posterDrop);
    drop.addEventListener('click', () => events.dropPoster(wait.key));
    actions.append(pick, drop);
  }
  const kind = element('td', '');
  write(kind, context.words.kinds.film);
  tr.append(nameCell(wait.name), kind, element('td', ''), note, actions);
  return tr;
}

/** The line under the row of film `film` with its subtitles in each language the map has. Each button
 *  names its language and what it does, by which a redraw finds it again. */
export function subtitlesRow(
  film: AssetId,
  lines: readonly SubtitlesLine[],
  columns: number,
  context: FileWordsContext,
  events: FilmRowEvents,
): HTMLTableRowElement {
  const { films } = context.words;
  const tr = element('tr', 'editor-files__subtitles');
  tr.dataset.subtitles = film;
  const td = element('td', 'editor-files__subtitlescell');
  td.colSpan = columns;
  const head = element('span', 'editor-files__subtitleshead');
  write(head, films.subtitles);
  const list = element('ul', 'editor-files__subtitleslist');
  for (const line of lines) {
    const item = element('li', 'editor-files__subtitlesline');
    const tag = element('span', 'editor-texts__tag');
    write(tag, line.name);
    const file = element('span', line.file === null ? 'editor-note' : 'editor-maptext');
    write(file, line.file ?? films.subtitlesNone);
    const add =
      line.file === null
        ? iconButton(GLYPH.plus, films.subtitlesAdd)
        : iconButton(GLYPH.swap, films.subtitlesReplace);
    add.dataset.language = line.language;
    add.dataset.action = 'pick';
    setTip(add, formatMessage(films.subtitlesAddTip, { language: line.name }));
    add.addEventListener('click', () => events.pickSubtitles(line.language));
    item.append(tag, file);
    if (line.file !== null && !line.held) {
      const missing = element('small', 'editor-files__missing');
      write(missing, context.words.missing);
      item.append(missing);
    }
    item.append(add);
    if (line.file !== null) {
      const remove = iconButton(GLYPH.bin, films.subtitlesRemove, REMOVING);
      remove.dataset.language = line.language;
      remove.dataset.action = 'remove';
      remove.addEventListener('click', () => events.removeSubtitles(line.language));
      item.append(remove);
    }
    list.append(item);
  }
  td.append(head, list);
  tr.append(td);
  return tr;
}
