import type { Asset, AssetId, MetaDocument } from '@open-northland/data/map-format';
import type { AssetUse } from '@open-northland/editor/assets';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import type { PendingUpload } from './session.js';
import { type FileWordsContext, fileSize, mib, recordingMinutes, useText } from './words.js';
import './files.css';

/** From this share of the cap the budget bar warns, an editor design value (UI.md „Pliki”). */
const BUDGET_WARN_SHARE = 0.85;
const PERCENT = 100;

/** What a picker offers for each kind of upload (UI.md „Obsługiwane pliki”); the content decides
 *  what a file is, never this list. */
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/webp', 'image/avif'];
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
  /** Its size before the conversion, for a recording uploaded this session. */
  readonly sourceBytes: number | undefined;
  readonly uses: readonly AssetUse[];
}

export interface FilesTabView {
  readonly kind: MetaDocument['kind'];
  readonly budget: {
    readonly bytes: number;
    readonly maxBytes: number;
    readonly count: number;
    readonly maxCount: number;
  };
  readonly rows: readonly FileRow[];
  readonly pending: readonly PendingUpload[];
  readonly error: string | null;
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
  open(use: AssetUse): void;
}

export interface FilesTab {
  readonly element: HTMLElement;
  show(view: FilesTabView): void;
}

/**
 * The tab „Pliki” (UI.md „Pliki”): the budget of the map's files and their count against the
 * format's caps, the drop area with „Dodaj plik” and what it takes, the last refusal, and the table
 * of the map's files with where each is used and what can be done with it. A recording that
 * converts is a row without actions; a file nothing uses carries the tag „nieużywany”.
 */
export function createFilesTab(context: () => FileWordsContext, events: FilesTabEvents): FilesTab {
  const root = element('div', 'editor-texts__scrollbox editor-files');
  const box = element('div', 'editor-files__box');
  root.append(box);

  const budget = element('div', 'editor-files__budget');
  const budgetLine = element('p', 'editor-files__budgetline');
  const bar = element('div', 'editor-files__bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(PERCENT));
  const fill = element('i', '');
  bar.append(fill);
  const countLine = element('p', 'editor-note');
  const roomLine = element('p', 'editor-note');
  budget.append(budgetLine, bar, countLine, roomLine);

  const picker = element('input', '');
  picker.type = 'file';
  picker.multiple = true;
  picker.accept = UPLOAD_ACCEPT.any;
  picker.hidden = true;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    if (files.length > 0) events.add(files);
  });
  const replacer = element('input', '');
  replacer.type = 'file';
  replacer.hidden = true;
  let replacing: FileRow | null = null;
  replacer.addEventListener('change', () => {
    const [file] = replacer.files ?? [];
    replacer.value = '';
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
  dropLead.append(dropText, add);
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

  const error = element('p', 'editor-files__error');
  error.setAttribute('role', 'alert');
  const errorText = element('span', '');
  const dismiss = button('on-button');
  dismiss.addEventListener('click', () => events.dismiss());
  error.append(element('span', 'editor-files__errorglyph', SHELL_GLYPH.warning), errorText, dismiss);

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
  box.append(budget, drop, error, empty, table, unusedLine);

  const cell = (text: string, className = ''): HTMLTableCellElement => {
    const node = element('td', className);
    write(node, text);
    return node;
  };
  const action = (label: string, run: () => void, className = 'on-button'): HTMLButtonElement => {
    const control = button(className);
    write(control, label);
    control.addEventListener('click', run);
    return control;
  };

  function nameCell(glyph: string, name: string): HTMLTableCellElement {
    const node = element('td', '');
    const label = element('span', 'editor-files__name', glyph);
    const bold = element('b', '');
    write(bold, name);
    label.append(bold);
    node.append(label);
    return node;
  }

  function fileRow(row: FileRow, view: FilesTabView): HTMLTableRowElement {
    const { words } = context();
    const recording = row.asset.type === 'audio/ogg';
    const tr = element('tr', 'editor-files__row');
    tr.dataset.asset = row.asset.id;
    if (row.uses.length === 0) tr.dataset.unused = 'true';
    const size = cell(fileSize(row.asset.bytes, context()), 'editor-files__size');
    if (recording && row.sourceBytes !== undefined) {
      const before = element('small', '');
      write(before, formatMessage(words.before, { size: fileSize(row.sourceBytes, context()) }));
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
        uses.append(action(useText(use, context()), () => events.open(use), 'editor-texts__link'));
      }
    }
    const actions = element('td', 'editor-files__actions');
    const playing = view.playing === row.asset.id;
    const replace = action(words.replace, () => {
      replacing = row;
      replacer.accept = recording ? UPLOAD_ACCEPT.recording : UPLOAD_ACCEPT.picture;
      replacer.click();
    });
    setTip(replace, words.replaceTip);
    actions.append(
      recording
        ? action(playing ? words.stop : words.play, () =>
            playing ? events.stop() : events.play(row.asset.id),
          )
        : action(words.preview, () => events.preview(row)),
      replace,
      action(words.remove, () => events.remove(row), 'on-button editor-files__remove'),
    );
    tr.append(
      nameCell(recording ? SHELL_GLYPH.sound : SHELL_GLYPH.picture, row.name),
      cell(recording ? words.kinds.recording : words.kinds.picture),
      size,
      uses,
      actions,
    );
    return tr;
  }

  function pendingRow(upload: PendingUpload): HTMLTableRowElement {
    const { words } = context();
    const tr = element('tr', 'editor-files__row editor-files__row--pending');
    tr.append(
      nameCell(SHELL_GLYPH.sound, upload.name),
      cell(words.kinds.recording),
      cell(words.converting, 'editor-files__size'),
      element('td', ''),
      element('td', ''),
    );
    return tr;
  }

  return {
    element: root,
    show(view) {
      const { words, localeTag } = context();
      const share = view.budget.bytes / view.budget.maxBytes;
      write(
        budgetLine,
        formatMessage(words.budget, {
          used: mib(view.budget.bytes, localeTag),
          max: mib(view.budget.maxBytes, localeTag),
        }),
      );
      setTip(budgetLine, words.budgetTip);
      budget.dataset.state = share >= 1 ? 'full' : share >= BUDGET_WARN_SHARE ? 'near' : 'ok';
      fill.style.width = `${Math.min(1, share) * PERCENT}%`;
      setAttribute(bar, 'aria-valuenow', String(Math.round(Math.min(1, share) * PERCENT)));
      setAttribute(bar, 'aria-label', words.budgetLabel);
      write(countLine, formatMessage(words.count, { count: view.budget.count, max: view.budget.maxCount }));
      write(roomLine, words.room);

      write(dropText, words.drop);
      write(addLabel, words.add);
      const line = (text: string): HTMLLIElement => {
        const item = element('li', '');
        write(item, text);
        return item;
      };
      caps.replaceChildren(
        line(
          formatMessage(words.caps.picture, {
            size: mib(view.caps.picture, localeTag),
            side: view.caps.side,
          }),
        ),
        line(
          formatMessage(words.caps.recording, {
            size: mib(view.caps.recording, localeTag),
            minutes: recordingMinutes(localeTag),
          }),
        ),
        line(words.caps.minimap),
      );
      write(supported, words.supported);

      setHidden(error, view.error === null);
      write(errorText, view.error ?? '');
      write(dismiss, words.dismiss);

      const nothing = view.rows.length === 0 && view.pending.length === 0;
      setHidden(empty, !nothing);
      setHidden(table, nothing);
      if (nothing) {
        const title = element('h3', 'on-section');
        write(title, words.empty.title);
        const note = element('p', 'editor-note');
        write(note, view.kind === 'skirmish' ? words.empty.skirmish : words.empty.scenario);
        empty.replaceChildren(title, note);
      }
      const heads = [words.columns.name, words.columns.kind, words.columns.size, words.columns.uses, ''];
      const headRow = element('tr', '');
      for (const text of heads) {
        const th = element('th', '');
        write(th, text);
        headRow.append(th);
      }
      head.replaceChildren(headRow);
      // A redraw keeps the keyboard on the button it was on.
      const focused = document.activeElement;
      const at =
        focused instanceof HTMLButtonElement && body.contains(focused)
          ? {
              asset: focused.closest<HTMLElement>('tr')?.dataset.asset,
              index: [...(focused.parentElement?.children ?? [])].indexOf(focused),
              cell: focused.closest('td')?.cellIndex ?? -1,
            }
          : null;
      body.replaceChildren(...view.rows.map((row) => fileRow(row, view)), ...view.pending.map(pendingRow));
      if (at !== null && at.asset !== undefined) {
        const row = body.querySelector<HTMLTableRowElement>(`tr[data-asset="${at.asset}"]`);
        const again = row?.cells[at.cell]?.querySelectorAll('button')[at.index];
        again?.focus();
      }

      const unused = view.rows.filter((row) => row.uses.length === 0).length;
      setHidden(unusedLine, unused === 0);
      write(
        unusedText,
        `${formatMessage(pluralForm(unused, words.unusedLine, localeTag), { count: unused })} `,
      );
      write(removeUnused, words.removeUnused);
    },
  };
}
