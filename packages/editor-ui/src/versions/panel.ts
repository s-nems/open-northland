import { type VersionName, versionName } from '@open-northland/editor/io';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import { MAX_VERSION_DESCRIPTION_CHARS, MAX_VERSION_LABEL_CHARS } from '@open-northland/map-format';
import type { MapVersionEntry } from '@open-northland/map-import/map-versions';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { keepingCardFocus } from '../controls/card-focus.js';
import { type EditorDialog, openEditorDialog } from '../controls/dialog.js';
import { iconButton, REMOVING } from '../controls/icon-button.js';
import { createNote, noteLine } from '../controls/note.js';
import { createToasts, type ToastActions, type Toasts } from '../controls/toast.js';
import type { EditorMessages } from '../i18n/index.js';
import {
  asMapFailureText,
  currentLine,
  nameOutcomeText,
  nameProblem,
  type PanelWords,
  replaceQuestion,
  restoredNotice,
  restoreFailureText,
  type VersionList,
  type VersionRow,
  versionList,
} from './panel-view.js';
import { KEPT_AUTO_VERSIONS } from './store.js';
import type { MapVersions, RestoredVersion, VersionNaming, WorkingCopy } from './stored-map.js';
import './versions.css';

/** The window's and a question's widths in design px: editor design values. */
const PANEL_WIDTH = 760;
const QUESTION_WIDTH = 520;
/** The lines the description field shows before it scrolls: an editor design value. */
const DESCRIPTION_ROWS = 3;

export interface VersionsPanelDeps {
  readonly words: EditorMessages;
  readonly versions: MapVersions;
  /** The map's name, under the window's title where the map is not the one open; null in the editor. */
  readonly mapName: string | null;
  /** The interface scale, which the panel's own plane takes. */
  readonly scale: () => number;
  /** Whether a deleted version goes to the system's trash, as on desktop, or is gone for good. */
  readonly trash: boolean;
  /** Holds the editor still, its map and panels taking no input, or lets it go. */
  readonly hold: (held: boolean) => void;
  /** Opens the map again after a restore, in place of the one open; null where the map is not open in
   *  the editor: the panel then stays and says what it restored. */
  readonly reopen: ((restored: RestoredVersion) => void) | null;
  /** Opens another map in place of the one open, after asking where that is not saved. */
  readonly openMap: (mapId: string) => void;
  /** Says what an action ended in while the panel is closed. */
  readonly say: (text: string) => void;
  /** Told once the panel closed, to give the keyboard back. */
  readonly closed: () => void;
}

/** The naming form's two fields: the label and the description. */
interface NamingFields {
  readonly input: HTMLInputElement;
  readonly described: HTMLTextAreaElement;
}

export interface VersionsPanel {
  show(): void;
  /** What the editor says after a restore, with the way back and to the panel. */
  restoredNotice(
    restored: RestoredVersion,
  ): Promise<{ readonly text: string; readonly actions: ToastActions }>;
  close(): void;
}

/**
 * The versions of a map: what its working copy is now, „Zapisz wersję” where the map is open, and each
 * version kept, named ones apart from automatic ones, with „Przywróć”, „Otwórz jako osobną mapę”,
 * „Pobierz” and „Usuń”. It lists again whenever the versions may have changed.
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
  /** Whether the automatic versions show, which lasts for the session: they hold the way back from a
   *  restore, so they open shown. */
  let autoOpen = true;
  /** Whether an action runs, which holds the other buttons. */
  let busy = false;
  /** The working copy as last listed, which a restore's question reads. */
  let working: WorkingCopy | null = null;
  /** The named versions whose whole description shows, by name, which lasts while the panel is open. */
  const expanded = new Set<string>();

  const toast = (text: string, actions?: ToastActions): void => {
    if (toasts === null) deps.say(text);
    else toasts.show(text, actions);
  };

  function show(): void {
    if (dialog !== null) return;
    const opened = openEditorDialog({
      title: own.title,
      ...(deps.mapName === null ? {} : { subtitle: deps.mapName }),
      width: PANEL_WIDTH,
      scale: deps.scale(),
      closeLabel: own.close,
      closed: () => {
        stopListening?.();
        stopListening = null;
        toasts?.dispose();
        toasts = null;
        dialog = null;
        expanded.clear();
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
    const naming = versions.naming === null ? null : namingForm(versions.naming);
    const lists = element('div', 'editor-versions__lists');
    const total = noteLine('', 'editor-note editor-versions__total');
    body.append(
      current,
      ...(naming === null ? [noteLine(own.nameInEditor, 'editor-note editor-versions__hint')] : naming),
      lists,
      total,
    );
    return { current, lists, total };
  }
  type Parts = ReturnType<typeof buildParts>;

  /** „Nazwa wersji” with the field holding the next label, „Zapisz wersję”, „Opis” under them and the
   *  note under the form. */
  function namingForm(naming: VersionNaming): readonly HTMLElement[] {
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
    const describedCaption = element('label', 'editor-versions__caption editor-versions__described');
    const describedText = element('span', '');
    write(describedText, own.description.label);
    const described = element('textarea', 'editor-textfield editor-versions__description-field');
    described.rows = DESCRIPTION_ROWS;
    described.maxLength = MAX_VERSION_DESCRIPTION_CHARS;
    described.spellcheck = false;
    described.placeholder = own.description.placeholder;
    describedCaption.append(describedText, described);
    const fields = { input, described };
    const note = createNote();
    form.append(caption, name, describedCaption);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!isDisabled(name)) void nameVersion(naming, fields, note);
    });
    // A line break is the description's own Enter; with Ctrl or ⌘ it saves, as „Zapisz wersję” does.
    described.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      form.requestSubmit();
    });
    for (const field of [input, described])
      field.addEventListener('input', () => setHidden(note.element, true));
    void naming.suggestNextLabel().then((label) => {
      if (input.value === '') input.value = label;
    });
    return [form, note.element];
  }

  async function list(parts: Parts): Promise<void> {
    let entries: readonly MapVersionEntry[];
    try {
      [entries, working] = await Promise.all([versions.list(), versions.current()]);
    } catch {
      parts.lists.replaceChildren(noteLine(own.unavailable));
      setHidden(parts.total, true);
      return;
    }
    if (dialog === null) return;
    write(parts.current, currentLine(working.version, own));
    const shown = versionList(entries, own, tag, working);
    // The versions a removal or a save draws anew keep the keyboard, which else falls out of the window.
    keepingCardFocus(
      parts.lists,
      {
        cards: '.editor-version',
        keyOf: (version) => version.dataset.version,
        buttons: '.editor-version__actions button',
      },
      dialog.window,
      () => parts.lists.replaceChildren(...sections(shown)),
    );
    clampDescriptions(parts.lists);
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
      noteLine(
        formatMessage(own.auto.about, { count: KEPT_AUTO_VERSIONS }),
        'editor-note editor-versions__about',
      ),
      ...shown.auto.map(rowElement),
    );
    return [named, auto];
  }

  function rowElement(row: VersionRow): HTMLElement {
    const root = element('article', `editor-version editor-version--${row.kind}`);
    root.dataset.version = row.name;
    if (row.now !== null) root.classList.add('editor-version--now');
    const head = element('div', 'editor-version__head');
    const title = element('h4', 'editor-version__title');
    write(title, row.title);
    head.append(title);
    if (row.now !== null) {
      const now = element('span', 'editor-version__now');
      write(now, row.now);
      head.append(now);
    }
    const facts = noteLine(row.facts, 'editor-version__facts');
    head.append(facts);
    if (row.description !== null) head.append(...descriptionParts(row.name, row.description));
    const actions = element('div', 'editor-version__actions');
    const action = (
      label: string,
      run: () => void,
      tip: string | null,
      refusal: string | null = null,
    ): HTMLButtonElement => {
      const press = button('on-button');
      write(press, label);
      if (refusal !== null) setDisabled(press, true);
      const said = refusal ?? tip;
      if (said !== null) setTip(press, said);
      press.addEventListener('click', () => {
        if (!isDisabled(press) && !busy) run();
      });
      return press;
    };
    const icon = (
      glyph: string,
      label: string,
      run: () => void,
      kind?: typeof REMOVING,
    ): HTMLButtonElement => {
      const press = iconButton(glyph, label, kind);
      press.addEventListener('click', () => {
        if (!busy) run();
      });
      return press;
    };
    actions.append(
      action(own.action.restore, () => askToRestore(row), own.action.restoreTip, row.newer),
      action(own.action.openAsMap, () => void openAsMap(row), own.action.openAsMapTip, row.newer),
      icon(GLYPH.download, own.action.download, () => void download(row)),
      icon(GLYPH.bin, own.action.remove, () => askToRemove(row), REMOVING),
    );
    root.append(head, actions);
    return root;
  }

  /** A named version's description, its first lines alone until „Pokaż cały opis” shows the rest; the
   *  button shows only once the text runs past those lines (`clampDescriptions`). */
  function descriptionParts(name: string, description: string): readonly HTMLElement[] {
    const text = noteLine(description, 'editor-version__description');
    const toggle = button('editor-link editor-version__more');
    const shown = (): void => {
      const whole = expanded.has(name);
      setClass(text, 'editor-version__description--whole', whole);
      write(toggle, whole ? own.description.less : own.description.more);
      toggle.setAttribute('aria-expanded', String(whole));
    };
    toggle.addEventListener('click', () => {
      if (!expanded.delete(name)) expanded.add(name);
      shown();
    });
    shown();
    setHidden(toggle, true);
    return [text, toggle];
  }

  /** Shows the toggle of each description in `lists` that its first lines do not hold whole. */
  function clampDescriptions(lists: HTMLElement): void {
    for (const text of lists.querySelectorAll<HTMLElement>('.editor-version__description')) {
      const toggle = text.nextElementSibling;
      if (!(toggle instanceof HTMLButtonElement)) continue;
      const clipped = text.scrollHeight > text.clientHeight;
      setHidden(toggle, !clipped && !text.classList.contains('editor-version__description--whole'));
    }
  }

  /** Runs `work` with the other buttons held; whatever it says goes in a toast, and so does a store that
   *  did not read. */
  async function running(work: () => Promise<string | null>): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const said = await work();
      if (said !== null) toast(said);
    } catch {
      toast(own.unavailable);
    } finally {
      busy = false;
    }
  }

  /** Saves the version the fields name, after asking where that replaces the named versions of its
   *  label; a cancel leaves the fields as they were. */
  async function nameVersion(
    naming: VersionNaming,
    fields: NamingFields,
    note: ReturnType<typeof createNote>,
  ): Promise<void> {
    const name = versionName(fields.input.value, fields.described.value);
    const problem = nameProblem(name, own, tag);
    if (problem !== null) {
      note.say(problem);
      return;
    }
    let replaced: readonly MapVersionEntry[];
    try {
      replaced = await naming.replaced(name);
    } catch {
      note.say(own.unavailable);
      return;
    }
    if (replaced.length === 0) {
      await saveVersion(naming, name, false, fields, note);
      return;
    }
    const question = replaceQuestion(name.label, replaced, own, tag);
    ask(
      question.title,
      question.lines,
      own.replace.confirm,
      () => void saveVersion(naming, name, true, fields, note),
      true,
      () => fields.input.focus(),
    );
  }

  /** Saves version `name`; once it is kept, the fields hold the next label and no description. */
  async function saveVersion(
    naming: VersionNaming,
    name: VersionName,
    replace: boolean,
    fields: NamingFields,
    note: ReturnType<typeof createNote>,
  ): Promise<void> {
    await running(async () => {
      const ended = nameOutcomeText(await naming.name(name, replace), name, panelWords, tag, deps.trash);
      if (!ended.kept) {
        note.say(ended.text);
        return null;
      }
      fields.described.value = '';
      fields.input.value = await naming.suggestNextLabel();
      return ended.text;
    });
  }

  /** A question before a step, opening on „Anuluj”; `danger` for one that takes something away;
   *  `cancelled` once it closed without the step. */
  function ask(
    title: string,
    lines: readonly string[],
    confirm: string,
    run: () => void,
    danger: boolean,
    cancelled: () => void = () => undefined,
  ): void {
    let confirmed = false;
    const question = openEditorDialog({
      title,
      width: QUESTION_WIDTH,
      scale: deps.scale(),
      // The dialog tells it closed before it runs the primary button's step.
      closed: () =>
        queueMicrotask(() => {
          if (!confirmed) cancelled();
        }),
      actions: {
        cancel: own.restore.cancel,
        primary: {
          label: confirm,
          run: () => {
            confirmed = true;
            run();
          },
        },
        startOn: 'cancel',
        ...(danger ? { danger: true as const } : {}),
      },
    });
    question.body.append(...lines.map((line) => noteLine(line)));
  }

  function askToRestore(row: VersionRow): void {
    ask(
      formatMessage(own.restore.title, { version: row.called }),
      [
        formatMessage(own.restore.body, { before: own.reason.beforeRestore }),
        own.restore.others,
        ...(working?.unsaved === true ? [own.restore.unsaved] : []),
      ],
      own.restore.confirm,
      () => void restore(row.name),
      false,
    );
  }

  async function restore(name: string): Promise<void> {
    await running(async () => {
      // No edit falls between the restore's save and the editor opening the restored map.
      if (deps.reopen !== null) deps.hold(true);
      const result = await versions.restore(name);
      if (result.kind === 'restored') {
        const restored = { version: name, before: result.before };
        if (deps.reopen !== null) {
          deps.reopen(restored);
          return null;
        }
        const notice = await noticeOf(restored);
        toast(notice.text, notice.actions);
        return null;
      }
      if (deps.reopen !== null) deps.hold(false);
      return restoreFailureText(result, panelWords);
    });
  }

  async function noticeOf({
    version,
    before,
  }: RestoredVersion): Promise<{ readonly text: string; readonly actions: ToastActions }> {
    const entries = await versions.list();
    // „Cofnij przywrócenie” restores the version this restore kept, at once, since that restore keeps
    // the map as it is now in its turn; one removed since answers `missing`, never an older one.
    const undo = entries.some((entry) => entry.name === before)
      ? [{ label: own.restored.undo, run: () => void restore(before) }]
      : [];
    return {
      text: restoredNotice(entries, version, own, tag),
      actions: [...undo, ...(dialog === null ? [{ label: own.restored.show, run: show }] : [])],
    };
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
    restoredNotice: noticeOf,
    close() {
      dialog?.close();
    },
  };
}
