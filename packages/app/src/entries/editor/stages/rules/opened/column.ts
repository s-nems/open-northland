import type { RuleId } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import {
  addEntry,
  type CatalogueSearch,
  catalogueSearch,
  duration,
  type PacedEdit,
  repeatTimes,
  type ScriptEdit,
  type ScriptIndex,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../i18n/editor/index.js';
import {
  bcp47Tag,
  currentLocale,
  formatMessage,
  messages,
  type PluralForms,
  pluralForm,
} from '../../../../../i18n/index.js';
import { notBuiltCard } from '../../../shell/panels.js';
import { openPicker, type Picker } from '../picker/picker.js';
import { GAP, type RuleReading } from '../reading.js';
import { createRuleEditor } from './editor.js';
import type { LineList } from './lines.js';

/** The language the picker's search also matches, beside the author's (RULES.md section 2). */
const SEARCH_LOCALE = 'eng';
const LINE_TABLES = { conditions: 'goals', actions: 'results' } as const;
const OTHER_LIST = { conditions: 'actions', actions: 'conditions' } as const;

export interface RuleColumnDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** Commit an edit of the main map's script as one undo step. */
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which the picker's own plane takes. */
  readonly scale: () => number;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  /** Ask about deleting rule `id`. */
  readonly delete: (id: RuleId) => void;
  /** Whether a line of another rule the game plays switches rule `id` on. */
  readonly switchedOnByOthers: (id: RuleId) => boolean;
}

/** The right column of the Reguły stage: the opened rule, or what opens there while none is. */
export interface RuleColumn {
  readonly element: HTMLElement;
  /** „Oryginalne nazwy”, for the stage's header. */
  readonly head: HTMLElement;
  /** Show rule `id`, or with null what opens here. */
  show(id: RuleId | null): void;
  /** Put the keyboard in the open rule's name. */
  focusName(): void;
  /** The picker while it is open. */
  picker(): Picker | null;
}

/**
 * The opened rule (UI.md "Opened rule") with its picker (UI.md "Picker"): a picked entry is one undo
 * step, the keyboard then on the new line; an edit that changes how a repeating rule is paced says so
 * in a toast. „Oryginalne nazwy” holds for the session.
 */
export function createRuleColumn(deps: RuleColumnDeps): RuleColumn {
  const { words, model, reading, index } = deps;
  const opened = words.rules.opened;
  const scope = model.main;
  const script = () => scope.script;
  let shown: RuleId | null = null;
  let originals = false;
  let picker: Picker | null = null;

  const nothingOpen = notBuiltCard(words.shell.notBuiltTitle, opened.nothingOpen).card;
  const editor = createRuleEditor({
    words,
    reading,
    index,
    script,
    documents: () => [scope.script, scope.strings, scope.briefing, model.meta],
    commit: deps.commit,
    commitPaced,
    select: deps.select,
    delete: deps.delete,
    pick: (id, list) => openRulePicker(id, list, ''),
    switchedOnByOthers: deps.switchedOnByOthers,
  });
  const column = element('div', 'editor-rules__opened');
  column.append(nothingOpen, editor.element);

  const head = element('label', 'editor-rules__originals');
  const toggle = createSwitch(opened.originals, opened.originalsTip, (on) => {
    originals = on;
    toggle.update(on, true);
    show(shown);
  });
  toggle.update(originals, true);
  const caption = element('span', '');
  write(caption, opened.originals);
  head.append(caption, toggle.element);

  function show(id: RuleId | null): void {
    shown = id;
    setHidden(nothingOpen, id !== null);
    setHidden(editor.element, id === null);
    if (id !== null) editor.show(id, originals);
  }

  /** Commit an edit that may change the pace of rule `id`, and say in a toast how it did. */
  function commitPaced(edit: PacedEdit, id: RuleId): void {
    const pauseOf = (): string => {
      const rule = index.rule(id)?.rule;
      return (rule === undefined ? null : reading.pause(rule)) ?? GAP;
    };
    const before = pauseOf();
    deps.commit(edit);
    switch (edit.pause) {
      case 'added':
        deps.toast(formatMessage(opened.paused, { pause: pauseOf() }));
        return;
      case 'removed':
        deps.toast(formatMessage(opened.pauseRemoved, { pause: before }));
        return;
      case 'unpaced': {
        const time = duration(reading.context.checkSeconds, reading.context);
        deps.toast(formatMessage(opened.pauseUnpaced, { time }));
        return;
      }
      case null:
        return;
    }
  }

  // The picker's search matches English too, once its words have loaded.
  let english: EditorMessages | null = null;
  let search: CatalogueSearch | null = null;
  if (currentLocale() !== SEARCH_LOCALE) {
    void loadEditorMessages(SEARCH_LOCALE).then((loaded) => {
      english = loaded;
      search = null;
    });
  }
  const pickerSearch = (): CatalogueSearch => {
    if (search !== null) return search;
    const tag = bcp47Tag(SEARCH_LOCALE);
    const plural = (count: number, forms: PluralForms) => pluralForm(count, forms, tag);
    const others =
      english === null ? [] : [{ ...reading.context, vocabulary: english.rules.vocabulary, plural }];
    search = catalogueSearch([reading.context, ...others]);
    return search;
  };

  /** The picker of a new line of `list` in rule `id`, its search holding `query`. A rule that repeats on
   *  an interval takes no second one: its `TimeGone` entry leads to that interval. */
  function openRulePicker(id: RuleId, list: LineList, query: string): void {
    const rule = index.rule(id)?.rule;
    if (rule === undefined) return;
    const { interval } = repeatTimes(rule);
    const line = interval === undefined ? undefined : rule.conditions[interval];
    const seconds = line?.op === 'TimeGone' ? line.seconds : null;
    const refused =
      list === 'conditions' && addEntry(script(), id, { table: 'goals', op: 'TimeGone' }).refused;
    picker = openPicker({
      words,
      table: LINE_TABLES[list],
      search: pickerSearch(),
      context: reading.context,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      query,
      interval: refused ? (seconds === null ? GAP : duration(seconds, reading.context)) : null,
      add(entry) {
        const before: readonly unknown[] = index.rule(id)?.rule[list] ?? [];
        commitPaced(addEntry(script(), id, entry), id);
        // Every line the edit kept is the object it was, so the first new one is where the line went.
        const after: readonly unknown[] = index.rule(id)?.rule[list] ?? [];
        const added = after.findIndex((each, at) => each !== before[at]);
        editor.focusLine(list, added < 0 ? after.length - 1 : added);
      },
      changeInterval() {
        if (interval !== undefined) editor.focusLine('conditions', interval);
      },
      other: (typed) => openRulePicker(id, OTHER_LIST[list], typed),
      closed() {
        picker = null;
      },
    });
  }

  return {
    element: column,
    head,
    show,
    focusName: () => editor.focusName(),
    picker: () => picker,
  };
}
