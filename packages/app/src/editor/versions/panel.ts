import { MAX_VERSION_LABEL_CHARS } from '@open-northland/map-format';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../hud/dom/parts/dom.js';
import { quietTextField } from '../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../i18n/index.js';
import { type EditorDialog, openEditorDialog } from '../controls/dialog.js';
import { createNote, noteLine } from '../controls/note.js';
import { createToasts, type Toasts } from '../controls/toast.js';
import type { MapSaver } from '../save/saver.js';
import type { OpenMapVersions } from './open-map.js';
import {
  asMapFailureText,
  currentLine,
  labelProblem,
  nameOutcomeText,
  type PanelWords,
  restoreFailureText,
  type VersionList,
  type VersionRow,
  versionList,
} from './panel-view.js';
import { KEPT_AUTO_VERSIONS } from './store.js';
import './versions.css';

/** The window's and a question's widths in design px: editor design values. */
const PANEL_WIDTH = 760;
const QUESTION_WIDTH = 520;

export interface VersionsPanelDeps {
  readonly words: EditorMessages;
  readonly versions: OpenMapVersions;
  readonly saver: Pick<MapSaver, 'storedIdentity' | 'unsaved'>;
  /** The interface scale, which the panel's own plane takes. */
  readonly scale: () => number;
  /** Whether a deleted version goes to the system's trash, as on desktop, or is gone for good. */
  readonly trash: boolean;
  /** Holds the editor still, its map and panels taking no input, or lets it go. */
  readonly hold: (held: boolean) => void;
  /** Opens the restored map again in place of the one open, its undo history left behind. */
  readonly reopen: (mapId: string) => void;
  /** Opens another map in place of the one open, after asking where that is not saved. */
  readonly openMap: (mapId: string) => void;
  /** Told once the panel closed, to give the keyboard back. */
  readonly closed: () => void;
}

export interface VersionsPanel {
  show(): void;
  close(): void;
}

/**
 * The versions of the open map: what the library holds now, „Nazwij wersję”, and each version kept,
 * named ones apart from automatic ones, with „Przywróć”, „Otwórz jako osobną mapę”, „Pobierz” and
 * „Usuń”. It lists again whenever the versions may have changed.
 */
export function createVersionsPanel(deps: VersionsPanelDeps): VersionsPanel {
  const { words, versions } = deps;
  const own = words.versions;
  const panelWords: PanelWords = {
    versions: own,
    save: words.shell.save,
    mapFile: words.mapFile,
    shell: words.shell,
  };
  const tag = bcp47Tag();
  let dialog: EditorDialog | null = null;
  let toasts: Toasts | null = null;
  let stopListening: (() => void) | null = null;
  /** Whether the automatic versions show, which lasts for the session. */
  let autoOpen = false;
  /** Whether an action runs, which holds the other buttons. */
  let busy = false;

  const toast = (text: string): void => {
    toasts?.show(text);
  };

  function show(): void {
    if (dialog !== null) return;
    const opened = openEditorDialog({
      title: own.title,
      width: PANEL_WIDTH,
      scale: deps.scale(),
      closeLabel: own.close,
      closed: () => {
        stopListening?.();
        stopListening = null;
        toasts?.dispose();
        toasts = null;
        dialog = null;
        deps.closed();
      },
    });
    opened.element.classList.add('editor-versions');
    dialog = opened;
    toasts = createToasts(opened.window);
    const parts = buildParts(opened.body);
    const refresh = (): void => void list(parts);
    stopListening = versions.listen(refresh);
    refresh();
  }

  function buildParts(body: HTMLElement) {
    const current = noteLine('', 'editor-note editor-versions__current');
    const form = element('form', 'editor-versions__name');
    const caption = element('label', 'editor-versions__caption');
    const captionText = element('span', '');
    write(captionText, own.name.label);
    const input = quietTextField(element('input', 'editor-textfield editor-versions__input'));
    input.type = 'text';
    input.maxLength = MAX_VERSION_LABEL_CHARS;
    caption.append(captionText, input);
    const name = button('on-button on-button--primary');
    name.type = 'submit';
    write(name, own.name.action);
    setTip(name, own.name.tip);
    const note = createNote();
    form.append(caption, name);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!isDisabled(name)) void nameVersion(input, note);
    });
    input.addEventListener('input', () => setHidden(note.element, true));
    const lists = element('div', 'editor-versions__lists');
    const total = noteLine('', 'editor-note editor-versions__total');
    body.append(current, form, note.element, lists, total);
    void versions.suggestNextLabel().then((label) => {
      if (input.value === '') input.value = label;
    });
    return { current, input, name, note, lists, total };
  }
  type Parts = ReturnType<typeof buildParts>;

  async function list(parts: Parts): Promise<void> {
    const line = currentLine(deps.saver.storedIdentity, own);
    write(parts.current, line ?? '');
    setHidden(parts.current, line === null);
    let entries: readonly MapVersionEntry[];
    try {
      entries = await versions.list();
    } catch {
      parts.lists.replaceChildren(noteLine(own.unavailable));
      setHidden(parts.total, true);
      return;
    }
    if (dialog === null) return;
    const shown = versionList(entries, own, tag);
    parts.lists.replaceChildren(...sections(shown));
    write(parts.total, shown.total ?? '');
    setHidden(parts.total, shown.total === null);
  }

  function sections(shown: VersionList): HTMLElement[] {
    if (shown.named.length === 0 && shown.auto.length === 0) return [noteLine(own.empty)];
    const named = element('section', 'editor-versions__section');
    const heading = element('h3', 'editor-versions__heading');
    write(heading, own.named);
    named.append(
      heading,
      ...(shown.named.length === 0 ? [noteLine(own.noNamed)] : shown.named.map(rowElement)),
    );
    if (shown.auto.length === 0) return [named];
    const auto = element('details', 'editor-versions__section editor-versions__auto');
    auto.open = autoOpen;
    auto.addEventListener('toggle', () => {
      autoOpen = auto.open;
    });
    const summary = element('summary', 'editor-versions__heading');
    write(summary, formatMessage(own.auto.heading, { count: shown.auto.length }));
    auto.append(
      summary,
      noteLine(formatMessage(own.auto.about, { count: KEPT_AUTO_VERSIONS })),
      ...shown.auto.map(rowElement),
    );
    return [named, auto];
  }

  function rowElement(row: VersionRow): HTMLElement {
    const root = element('article', `editor-version editor-version--${row.kind}`);
    root.dataset.version = row.name;
    const head = element('div', 'editor-version__head');
    const title = element('h4', 'editor-version__title');
    write(title, row.title);
    const badge = element('span', 'editor-version__badge');
    write(badge, row.badge);
    head.append(title, badge);
    const facts = noteLine(row.facts, 'editor-version__facts');
    const actions = element('div', 'editor-version__actions');
    const action = (label: string, run: () => void, refusal: string | null = null): HTMLButtonElement => {
      const press = button('on-button');
      write(press, label);
      if (refusal !== null) {
        setDisabled(press, true);
        setTip(press, refusal);
      }
      press.addEventListener('click', () => {
        if (!isDisabled(press) && !busy) run();
      });
      return press;
    };
    actions.append(
      action(own.action.restore, () => askToRestore(row), row.newer),
      action(own.action.openAsMap, () => void openAsMap(row), row.newer),
      action(own.action.download, () => void download(row)),
      action(own.action.remove, () => askToRemove(row)),
    );
    root.append(head, facts, actions);
    return root;
  }

  /** Runs `work` with the other buttons held; whatever it says goes in a toast. */
  async function running(work: () => Promise<string | null>): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const said = await work();
      if (said !== null) toast(said);
    } finally {
      busy = false;
    }
  }

  async function nameVersion(input: HTMLInputElement, note: ReturnType<typeof createNote>): Promise<void> {
    const label = input.value;
    const problem = labelProblem(label, own, tag);
    if (problem !== null) {
      note.say(problem);
      return;
    }
    await running(async () => {
      const ended = nameOutcomeText(await versions.name(label), label, panelWords, tag);
      if (!ended.kept) {
        note.say(ended.text);
        return null;
      }
      input.value = await versions.suggestNextLabel();
      return ended.text;
    });
  }

  /** A question before a step, opening on „Anuluj”; `danger` for one that takes something away. */
  function ask(
    title: string,
    lines: readonly string[],
    confirm: string,
    run: () => void,
    danger: boolean,
  ): void {
    const question = openEditorDialog({
      title,
      width: QUESTION_WIDTH,
      scale: deps.scale(),
      closed: () => undefined,
      actions: {
        cancel: own.restore.cancel,
        primary: { label: confirm, run },
        startOn: 'cancel',
        ...(danger ? { danger: true as const } : {}),
      },
    });
    question.body.append(...lines.map((line) => noteLine(line)));
  }

  function askToRestore(row: VersionRow): void {
    ask(
      formatMessage(own.restore.title, { version: row.called }),
      [own.restore.body, ...(deps.saver.unsaved ? [own.restore.unsaved] : [])],
      own.restore.confirm,
      () => void restore(row),
      false,
    );
  }

  async function restore(row: VersionRow): Promise<void> {
    await running(async () => {
      // No edit falls between the restore's save and the editor opening the restored map.
      deps.hold(true);
      const result = await versions.restore(row.name);
      if (result.kind === 'restored') {
        deps.reopen(result.mapId);
        return null;
      }
      deps.hold(false);
      return restoreFailureText(result, panelWords);
    });
  }

  async function openAsMap(row: VersionRow): Promise<void> {
    await running(async () => {
      const result = await versions.openAsMap(row.name);
      if (result.kind !== 'stored') return asMapFailureText(result, panelWords);
      dialog?.close();
      deps.openMap(result.map.mapId);
      return null;
    });
  }

  async function download(row: VersionRow): Promise<void> {
    await running(async () => {
      const delivered = await versions.exportFile(row.name);
      switch (delivered.kind) {
        case 'saved':
          return formatMessage(words.mapFile.saved, { file: delivered.name });
        case 'failed':
          return words.mapFile.saveFailed;
        case 'missing':
          return own.failure.missing;
        case 'cancelled':
          return null;
      }
    });
  }

  function askToRemove(row: VersionRow): void {
    ask(
      formatMessage(own.remove.title, { version: row.called }),
      [deps.trash ? own.remove.trash : own.remove.permanent],
      own.remove.confirm,
      () => void remove(row),
      true,
    );
  }

  async function remove(row: VersionRow): Promise<void> {
    await running(async () => {
      const ended = await versions.remove(row.name);
      if (ended === 'failed') return own.toast.removeFailed;
      return formatMessage(deps.trash ? own.toast.trashed : own.toast.removed, { version: row.called });
    });
  }

  return {
    show,
    close() {
      dialog?.close();
    },
  };
}
